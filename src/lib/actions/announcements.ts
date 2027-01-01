"use server";

import { updateTag } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { announcementEditorProblem } from "@/lib/auth/admin-access";
import { getAdminCheck } from "@/lib/data/admin";
import { ANNOUNCEMENT_PDF_BUCKET, ANNOUNCEMENTS_TAG } from "@/lib/data/announcement-feed";
import { ROADBLOCKS_TAG, STALE_CHANGE, staleChangeMessage, toChangePayload } from "@/lib/data/roadblock-feed";
import { sendWaitingEmails } from "@/lib/email/send";
import { closedDays, matchProblem, type PostedRoadblock } from "@/lib/post-match";
import { createClient } from "@/lib/supabase/server";
import {
  announcementFields,
  parseAnnouncement,
  parsePost,
  pdfDisplayName,
  pdfProblem,
  type AnnouncementField,
  type AnnouncementInput,
} from "@/lib/validation/announcement";
import { parseRoadblockChanges, type RoadblockChange } from "@/lib/validation/roadblock";

/**
 * Publish, edit and delete announcements, and save a post from the Post tab (announcements together
 * with roadblocks). Only an admin who typed the 6-digit code in this session
 * may do it. Next.js checks that each call comes from our own site, but anyone can still call a
 * Server Action without our form, so every action checks the person and the input again here.
 * The database checks the same rule once more (Row Level Security, migration create_announcements).
 */

export type AnnouncementResult = { ok: true } | { ok: false; message: string; field?: AnnouncementField };

const NOT_SAVED: AnnouncementResult = { ok: false, message: "We couldn't save the announcement. Try again." };
const GONE: AnnouncementResult = { ok: false, message: "That announcement no longer exists. It may have been deleted." };
const NO_UPLOAD: AnnouncementResult = { ok: false, message: "We couldn't upload the PDF. Try again.", field: "pdf" };
/** A 4 MB PDF (or a post's 4 MB of PDFs) can take a while to send, so uploads get 30 seconds, not 8. */
const UPLOAD_TIMEOUT_MS = 30_000;

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Pdf = { bytes: Uint8Array; name: string };

/** null when the signed-in person may change announcements; otherwise the message to show. */
async function editorProblem(): Promise<{ ok: false; message: string } | null> {
  // getAdminCheck asks Supabase Auth itself (getUser), so a login cookie copied before sign-out fails.
  const { viewer, access } = await getAdminCheck();
  const problem = announcementEditorProblem(viewer, access);
  return problem ? { ok: false, message: problem } : null;
}

/** A PDF from the form, checked: null when none was sent, or the problem with it. */
async function readPdf(file: FormDataEntryValue | null): Promise<Pdf | null | { problem: string }> {
  if (file === null) return null;
  if (typeof file === "string") return { problem: "That file is not a PDF." };
  // Look at the first bytes before reading the whole file.
  const problem = pdfProblem(file, new Uint8Array(await file.slice(0, 8).arrayBuffer()));
  if (problem) return { problem };
  return { bytes: new Uint8Array(await file.arrayBuffer()), name: pdfDisplayName(file.name) };
}

/**
 * Stores the PDF under a new random name and returns that name, or null when the upload failed.
 * We send the checked bytes with our own type, never the type the browser claimed.
 * upsert: false, so an upload can never replace a file that is already there.
 */
async function uploadPdf(supabase: Supabase, pdf: Pdf): Promise<string | null> {
  const path = `${crypto.randomUUID()}.pdf`;
  const { error } = await supabase.storage
    .from(ANNOUNCEMENT_PDF_BUCKET)
    .upload(path, pdf.bytes, { contentType: "application/pdf", upsert: false });
  if (error) {
    console.error("[announcements] PDF upload failed");
    return null;
  }
  return path;
}

/** Deletes PDFs nothing uses any more. If that fails, an unused file stays behind: harmless, so we only log it. */
async function removePdfs(supabase: Supabase, paths: (string | null)[]) {
  const unused = paths.filter((p): p is string => !!p);
  if (unused.length === 0) return;
  const { error } = await supabase.storage.from(ANNOUNCEMENT_PDF_BUCKET).remove(unused);
  if (error) console.error("[announcements] could not delete an unused PDF");
}

/**
 * The columns the form may set. The author, created_by and created_at are never sent: the database
 * fills them in, and it does not let anyone else write them.
 */
function toRow(a: AnnouncementInput) {
  return {
    title: a.title,
    body: a.body,
    priority: a.priority,
    area_ids: a.areaIds,
    period_start: a.periodStart,
    period_end: a.periodEnd,
  };
}

const announcementId = z.uuid();

export async function createAnnouncement(form: FormData): Promise<AnnouncementResult> {
  // 1. Who is asking?
  const denied = await editorProblem();
  if (denied) return denied;

  // 2. Check the input on the server, even though the form checked it already.
  if (!(form instanceof FormData)) return NOT_SAVED;
  const parsed = parseAnnouncement(announcementFields(form));
  if (!parsed.ok) return parsed;
  const pdf = await readPdf(form.get("pdf"));
  if (pdf && "problem" in pdf) return { ok: false, message: pdf.problem, field: "pdf" };

  // 3. Save: the PDF first, then the row that points to it.
  const supabase = await createClient({ timeoutMs: UPLOAD_TIMEOUT_MS });
  const path = pdf ? await uploadPdf(supabase, pdf) : null;
  if (pdf && !path) return NO_UPLOAD;

  const { error } = await supabase
    .from("announcements")
    .insert({ ...toRow(parsed.data), pdf_path: path, pdf_name: pdf?.name ?? null });
  if (error) {
    console.error("[announcements] publish failed", error.code);
    await removePdfs(supabase, [path]); // the row was not saved, so its PDF is not needed
    return NOT_SAVED;
  }

  // 4. Clear the cached list, so every page shows the new announcement now.
  updateTag(ANNOUNCEMENTS_TAG);
  // 5. Send the emails after this answer, so the admin does not wait for the mail server.
  after(sendWaitingEmails);
  return { ok: true };
}

/**
 * Saves changes to one announcement. The form may carry a new "pdf" (it replaces the old one), or
 * removePdf=true (the old one is taken off). With neither, the PDF stays as it is.
 */
export async function updateAnnouncement(id: string, form: FormData): Promise<AnnouncementResult> {
  const denied = await editorProblem();
  if (denied) return denied;

  if (!announcementId.safeParse(id).success) return GONE;
  if (!(form instanceof FormData)) return NOT_SAVED;
  const parsed = parseAnnouncement(announcementFields(form));
  if (!parsed.ok) return parsed;
  const pdf = await readPdf(form.get("pdf"));
  if (pdf && "problem" in pdf) return { ok: false, message: pdf.problem, field: "pdf" };
  const removePdf = form.get("removePdf") === "true";

  const supabase = await createClient({ timeoutMs: UPLOAD_TIMEOUT_MS });
  // Is it still there, and which PDF does it have now (to delete it after a replace)?
  const { data: current, error: readError } = await supabase
    .from("announcements")
    .select("pdf_path")
    .eq("id", id)
    .maybeSingle<{ pdf_path: string | null }>();
  if (readError) {
    console.error("[announcements] edit failed", readError.code);
    return NOT_SAVED;
  }
  if (!current) return GONE;

  const path = pdf ? await uploadPdf(supabase, pdf) : null;
  if (pdf && !path) return NO_UPLOAD;
  const pdfChange = pdf ? { pdf_path: path, pdf_name: pdf.name } : removePdf ? { pdf_path: null, pdf_name: null } : {};

  // .select() returns the changed rows. None means it was deleted meanwhile (or the database refused).
  const { data: saved, error } = await supabase
    .from("announcements")
    .update({ ...toRow(parsed.data), ...pdfChange })
    .eq("id", id)
    .select("id");
  if (error || !saved?.length) {
    if (error) console.error("[announcements] edit failed", error.code);
    await removePdfs(supabase, [path]);
    return error ? NOT_SAVED : GONE;
  }

  if (pdf || removePdf) await removePdfs(supabase, [current.pdf_path]);
  updateTag(ANNOUNCEMENTS_TAG);
  after(sendWaitingEmails);
  return { ok: true };
}

export async function deleteAnnouncement(id: string): Promise<AnnouncementResult> {
  const denied = await editorProblem();
  if (denied) return denied;
  if (!announcementId.safeParse(id).success) return GONE;

  const supabase = await createClient();
  // Delete the row and get back its PDF path in the same step.
  const { data, error } = await supabase
    .from("announcements")
    .delete()
    .eq("id", id)
    .select("pdf_path")
    .overrideTypes<{ pdf_path: string | null }[], { merge: false }>();
  if (error) {
    console.error("[announcements] delete failed", error.code);
    return { ok: false, message: "We couldn't delete the announcement. Try again." };
  }

  // Refresh the list either way: if it was already gone, the old row leaves the screen too.
  updateTag(ANNOUNCEMENTS_TAG);
  if (data.length === 0) return GONE;
  await removePdfs(supabase, data.map((row) => row.pdf_path));
  return { ok: true };
}

/**
 * Another admin was faster with one of these roadblocks, so the database stopped the post.
 * Look at how they are now, to tell this admin which road it is about.
 */
async function staleMessage(supabase: Supabase, changes: RoadblockChange[]): Promise<string> {
  const ids = changes.flatMap((c) => (c.kind === "add" ? [] : [c.id]));
  const { data } = await supabase
    .from("roadblocks")
    .select("id, road, archive_reason")
    .in("id", ids)
    .overrideTypes<{ id: string; road: string; archive_reason: string | null }[], { merge: false }>();
  return staleChangeMessage(changes, data ?? []);
}

/**
 * Where the roadblocks of this post are, and which days they close the road. A "remove" sends only
 * an id, so we look up its area. null when the database can't be read.
 */
async function postedInDatabase(supabase: Supabase, changes: RoadblockChange[]): Promise<PostedRoadblock[] | null> {
  const removed = changes.flatMap((c) => (c.kind === "remove" ? [c.id] : []));
  const posted = changes.flatMap((c) =>
    c.kind === "remove" ? [] : [{ areaId: c.roadblock.areaId, days: closedDays(c.kind, c.roadblock) }],
  );
  if (removed.length === 0) return posted;
  const { data, error } = await supabase
    .from("roadblocks")
    .select("area_id")
    .in("id", removed)
    .overrideTypes<{ area_id: string }[], { merge: false }>();
  if (error) {
    console.error("[announcements] could not read the removed roadblocks", error.code);
    return null;
  }
  return [...posted, ...data.map((row) => ({ areaId: row.area_id, days: null }))];
}

export type PostResult = { ok: true; published: number; roadblocks: number } | { ok: false; message: string };

/**
 * The Post tab: saves one post, its announcements and its roadblock changes (add, edit, mark as done,
 * remove, restore), together or not at all. It may have only roadblock changes, or only announcements.
 * They come in one request: "count", "0.title", "0.pdf", "1.title", ... and "roadblocks" (JSON text).
 * Everything is checked before anything is saved. The database function publish_post then saves it
 * all in one step, so the public never reads about a closure that is not on the map. If that fails,
 * the PDFs uploaded for the post are deleted again.
 */
export async function publishPost(form: FormData): Promise<PostResult> {
  const denied = await editorProblem();
  if (denied) return { ok: false, message: denied.message };

  // Check everything first: every announcement, every roadblock, then the bytes of every PDF.
  if (!(form instanceof FormData)) return { ok: false, message: "We couldn't publish the post. Try again." };
  const roadblocks = parseRoadblockChanges(form.get("roadblocks"));
  if (!roadblocks.ok) return roadblocks;
  const post = parsePost(form, roadblocks.changes.length);
  if (!post.ok) return post;
  const supabase = await createClient({ timeoutMs: UPLOAD_TIMEOUT_MS });
  // An announcement must fit the roadblocks it is posted with: their location, and around their dates.
  const posted = await postedInDatabase(supabase, roadblocks.changes);
  if (!posted) return { ok: false, message: "We couldn't publish the post, so nothing was changed. Try again." };
  for (const [i, item] of post.items.entries()) {
    const mismatch = matchProblem(item.data, posted);
    if (mismatch) return { ok: false, message: `Announcement ${i + 1}: ${mismatch.message}` };
  }
  const pdfs: (Pdf | null)[] = [];
  for (const [i, item] of post.items.entries()) {
    const pdf = await readPdf(item.pdf);
    if (pdf && "problem" in pdf) return { ok: false, message: `Announcement ${i + 1}: ${pdf.problem}` };
    pdfs.push(pdf);
  }

  // Upload the PDFs one by one. If one fails, delete the ones already uploaded and stop.
  const paths: (string | null)[] = [];
  for (const pdf of pdfs) {
    const path = pdf ? await uploadPdf(supabase, pdf) : null;
    if (pdf && !path) {
      await removePdfs(supabase, paths);
      return { ok: false, message: "We couldn't upload a PDF, so nothing was posted. Try again." };
    }
    paths.push(path);
  }

  // One call saves everything, or nothing.
  const { error } = await supabase.rpc("publish_post", {
    new_announcements: post.items.map((item, i) => ({ ...toRow(item.data), pdf_path: paths[i], pdf_name: pdfs[i]?.name ?? null })),
    roadblock_changes: roadblocks.changes.map(toChangePayload),
  });
  if (error) {
    console.error("[announcements] post failed", error.code);
    await removePdfs(supabase, paths);
    if (error.code === STALE_CHANGE) {
      updateTag(ROADBLOCKS_TAG); // also sends this admin the newest lists
      return { ok: false, message: await staleMessage(supabase, roadblocks.changes) };
    }
    return { ok: false, message: "We couldn't publish the post, so nothing was changed. Try again." };
  }

  // Clear both cached lists, so every page shows the post now.
  updateTag(ANNOUNCEMENTS_TAG);
  updateTag(ROADBLOCKS_TAG);
  // Only an announcement tells people something. A post with only roadblock changes sends nothing.
  if (post.items.length > 0) after(sendWaitingEmails);
  return { ok: true, published: post.items.length, roadblocks: roadblocks.changes.length };
}
