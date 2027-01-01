"use server";

import { refresh, updateTag } from "next/cache";
import { after } from "next/server";
import { reportReviewerProblem } from "@/lib/auth/admin-access";
import { getAdminCheck } from "@/lib/data/admin";
import { REPORT_COUNTS_TAG, REPORT_PHOTO_BUCKET, reportCode } from "@/lib/data/report-feed";
import { getCheckedLogin } from "@/lib/data/viewer";
import { sendWaitingEmails } from "@/lib/email/send";
import { STAR_RULE } from "@/lib/report-review";
import { createClient } from "@/lib/supabase/server";
import type { ReportAction } from "@/lib/types";
import {
  MAX_UPDATES,
  parseReport,
  parseReview,
  photoProblem,
  REPORT_NOT_SAVED,
  reporterProblem,
  reportFields,
  reportPhotos,
  REVIEW_NOT_SAVED,
} from "@/lib/validation/report";

/** On success: the report's number, and whether the text became an update of a report that was still open. */
export type SubmitReportResult = { ok: true; id: string; update: boolean } | { ok: false; message: string };

/** The error codes that the database function submit_report uses. */
const NOT_ON_THE_MAP = "P0002";
const NO_UPDATES_LEFT = "P0003";

/** Photos can take a while to send, so uploads get 30 seconds, not 8. */
const UPLOAD_TIMEOUT_MS = 30_000;
type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The photos from the form as bytes, each one checked, or the first problem. */
async function readPhotos(form: FormData): Promise<{ ok: true; photos: Uint8Array[] } | { ok: false; message: string }> {
  const sent = reportPhotos(form);
  if (!sent.ok) return sent;
  const photos: Uint8Array[] = [];
  for (const file of sent.photos) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const problem = photoProblem(file, bytes);
    if (problem) return { ok: false, message: problem };
    photos.push(bytes);
  }
  return { ok: true, photos };
}

/**
 * Stores the photos in the citizen's own folder, each under a new random name, and gives their places
 * in order. If one fails, the others are removed again and the answer is null.
 */
async function uploadPhotos(supabase: Supabase, citizenId: string, photos: Uint8Array[]): Promise<string[] | null> {
  const bucket = supabase.storage.from(REPORT_PHOTO_BUCKET);
  const paths = photos.map(() => `${citizenId}/${crypto.randomUUID()}.jpg`);
  // We send our own type, never the one the browser claimed. upsert: false never replaces a file.
  const results = await Promise.all(
    photos.map((bytes, i) => bucket.upload(paths[i], bytes, { contentType: "image/jpeg", upsert: false })),
  );
  if (results.every((result) => !result.error)) return paths;
  console.error("[reports] photo upload failed");
  await removePhotos(supabase, paths);
  return null;
}

/** Removes photos that no report uses. The database refuses it for a photo that is part of a report. */
async function removePhotos(supabase: Supabase, paths: string[]) {
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(REPORT_PHOTO_BUCKET).remove(paths);
  // Then an unused file stays behind. Nobody but its owner and the admins can see it, so we only log it.
  if (error) console.error("[reports] could not delete an unused photo");
}

/**
 * Sends a citizen's report with its photos, or adds an update to the one that is still waiting for review.
 * Next.js checks that each call comes from our own site, but anyone can still call a Server Action
 * without our form, so the person and the input are checked again here. The database checks once more
 * (Row Level Security, migrations create_reports and report_photos).
 */
export async function submitReport(form: FormData): Promise<SubmitReportResult> {
  // 1. Who is asking? This asks Supabase Auth itself (getUser), so a login cookie copied before
  //    sign-out fails. Only citizens may send a report.
  const { viewer } = await getCheckedLogin();
  const problem = reporterProblem(viewer);
  // A guest always has a problem. Asking it again tells TypeScript that viewer.id exists from here on.
  if (problem || viewer.role === "guest") return { ok: false, message: problem ?? REPORT_NOT_SAVED };

  // 2. Check the text and the photos on the server, even though the form checked them already.
  if (!(form instanceof FormData)) return { ok: false, message: REPORT_NOT_SAVED };
  const parsed = parseReport(reportFields(form));
  if (!parsed.ok) return parsed;
  const { roadblockId, category, observedAt, note } = parsed.data;
  const read = await readPhotos(form);
  if (!read.ok) return read;

  // 3. Store the photos first, because the database only accepts photos that are really there.
  const supabase = await createClient({ timeoutMs: UPLOAD_TIMEOUT_MS });
  const photos = await uploadPhotos(supabase, viewer.id, read.photos);
  if (!photos) return { ok: false, message: "We couldn't upload your photos, so nothing was sent. Try again." };

  // 4. Save the text and its photos in one step. We never send who the person is: the database reads
  //    it from the login token. It also decides whether this is a new report or an update, so two open
  //    tabs can't get it wrong.
  const { data, error } = await supabase.rpc("submit_report", { target: roadblockId, category, observed_at: observedAt, note, photos });
  const saved = data as { id: number; update: boolean } | null;
  if (error || !saved) await removePhotos(supabase, photos); // not saved, so its photos are not needed

  if (error?.code === NOT_ON_THE_MAP) {
    refresh(); // sends the newest list of roadblocks for the form
    return { ok: false, message: "That roadblock is no longer on the map, so it can't be reported." };
  }
  if (error?.code === NO_UPDATES_LEFT) {
    return { ok: false, message: `This report already has ${MAX_UPDATES} updates. Please wait until an admin reviews it.` };
  }
  if (error || !saved) {
    // The team sees the error code in the log; never who the person is or what they wrote.
    console.error(`[reports] submit failed: code=${error?.code || "none"}`);
    return { ok: false, message: REPORT_NOT_SAVED };
  }

  // 5. A new report changes the public number, and the admins get an email about it. That is sent after
  //    this answer, so the citizen does not wait for the mail server. An update does neither.
  if (!saved.update) {
    updateTag(REPORT_COUNTS_TAG);
    after(sendWaitingEmails);
  }
  // And show the person's newest list now.
  refresh();
  return { ok: true, id: reportCode(saved.id), update: saved.update };
}

export type ReviewResult = { ok: true } | { ok: false; message: string };

/** What each action changes in the table reports. Any time will do here: the database writes its own. */
const REVIEW_CHANGE: Record<ReportAction, (now: string) => { viewed_at: string | null } | { focused_at: string | null }> = {
  viewed: (now) => ({ viewed_at: now }),
  unviewed: () => ({ viewed_at: null }),
  focused: (now) => ({ focused_at: now }),
  unfocused: () => ({ focused_at: null }),
};

/** Postgres: the change would give one person two open reports about one roadblock. */
const TWO_OPEN_REPORTS = "23505";
/** Postgres: the change breaks a check. In a review that is the star rule: a star is only for a viewed report. */
const BREAKS_STAR_RULE = "23514";

/**
 * An admin marks reports as viewed or pending, or stars them (FR-04, FR-05). Only an admin who typed
 * the 6-digit code in this session may do it; the database checks that again (migration review_reports).
 * It also writes the log of who did it, so nothing here can forget that.
 */
export async function reviewReports(input: unknown): Promise<ReviewResult> {
  // 1. Who is asking? This asks Supabase Auth itself (getUser), so a login cookie copied before
  //    sign-out fails.
  const { viewer, access } = await getAdminCheck();
  const problem = reportReviewerProblem(viewer, access);
  if (problem) return { ok: false, message: problem };

  // 2. Check the input on the server.
  const parsed = parseReview(input);
  if (!parsed.ok) return parsed;
  const { ids, action } = parsed.data;

  // 3. Save. When a database rule refuses, Supabase gives no error, only no rows. So ask for the rows back.
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reports")
    .update(REVIEW_CHANGE[action](new Date().toISOString()))
    .in("id", ids)
    .select("id");

  if (error?.code === TWO_OPEN_REPORTS) {
    refresh(); // the newer report may not be on the admin's screen yet
    return { ok: false, message: "This citizen has already sent a newer report about the same roadblock, so this one can't go back to pending." };
  }
  const starProblem = STAR_RULE[action];
  if (error?.code === BREAKS_STAR_RULE && starProblem) {
    refresh(); // another admin changed it a moment ago
    return { ok: false, message: starProblem };
  }
  if (error || data.length === 0) {
    console.error(`[reports] review failed: code=${error?.code || "no row changed"}`);
    return { ok: false, message: REVIEW_NOT_SAVED };
  }

  // 4. Send the page again with the new list, so the numbers and the log are right.
  refresh();
  return { ok: true };
}
