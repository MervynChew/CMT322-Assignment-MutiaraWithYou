import { z } from "zod";
import { AREAS, isAreaId } from "@/lib/areas";
import { malaysiaDay } from "@/lib/time";
import type { Announcement } from "@/lib/types";

/**
 * What the server accepts when an admin publishes or edits an announcement.
 * The form checks the same things first, but anyone can call a Server Action without our form,
 * so the server checks again. The limits match the database rules (migration create_announcements).
 */

/**
 * The largest PDF we keep: 4 MB. Vercel, where the app runs, accepts at most 4.5 MB in one
 * request, and the form adds a little around the file. A whole post (several announcements in
 * one request) has the same 4 MB for all its PDFs together. The storage bucket allows 5 MB.
 */
export const ANNOUNCEMENT_PDF_MAX_BYTES = 4 * 1024 * 1024;
/** At most this many announcements in one post from the Post tab. */
export const MAX_POST_ANNOUNCEMENTS = 5;
/** What the form sends when the admin picks "All areas". The database keeps it as an empty list. */
export const ALL_AREAS = "all";

const PERIOD_ERROR = { path: ["period"] };

/** "2027-01-05": a day that really exists, between 2000 and 2099. */
function isRealDay(value: string): boolean {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  // Month 13 gives no date at all. 2027-02-30 rolls over to 2 March, so it no longer reads the same.
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** A date box: empty (no date, saved as null) or a real day. */
const optionalDay = z
  .string({ error: "Pick a real date." })
  .trim()
  .refine((v) => v === "" || isRealDay(v), "Pick a real date.")
  .transform((v) => v || null);

const PICK_AREAS = "Pick the affected location, or All areas.";

/**
 * The affected location: "all" on its own, or one or more areas from our list. Picking nothing is
 * refused, so a forgotten location never becomes "all areas".
 * Saved as area ids in the order of our list, each once; an empty list means all areas.
 */
const areaChoice = z
  .array(z.string({ error: PICK_AREAS }), { error: PICK_AREAS })
  .min(1, PICK_AREAS)
  .refine((ids) => ids.every(isAreaId) || (ids.length === 1 && ids[0] === ALL_AREAS), PICK_AREAS)
  .transform((ids) => {
    const picked = AREAS.map((a) => a.id).filter((id) => ids.includes(id));
    // All 11 picked one by one is the same as "all areas". For "all" itself, picked is already empty.
    return picked.length === AREAS.length ? [] : picked;
  });

export const announcementSchema = z
  .object({
    title: z
      .string({ error: "Add a title." })
      .trim()
      .min(5, "Title needs at least 5 characters.")
      .max(120, "Keep the title to 120 characters or fewer."),
    body: z
      .string({ error: "Add a few details." })
      .trim()
      .min(10, "Add a few details.")
      .max(2000, "Keep the details to 2,000 characters or fewer."),
    priority: z.enum(["info", "important", "urgent"], { error: "Pick a priority." }),
    areaIds: areaChoice,
    // Both dates report to one "period" spot on the form, under the two date boxes.
    periodStart: optionalDay,
    periodEnd: optionalDay,
  })
  // z.object drops every field it does not list, so "author_name" or "created_by" never get through.
  .superRefine((a, ctx) => {
    if (a.periodEnd && !a.periodStart) ctx.addIssue({ code: "custom", message: "Add the effective date too.", ...PERIOD_ERROR });
    // Days in YYYY-MM-DD form sort the same way as text, so < compares them correctly.
    else if (a.periodStart && a.periodEnd && a.periodEnd < a.periodStart)
      ctx.addIssue({ code: "custom", message: "Period end must be after the start.", ...PERIOD_ERROR });
  });

export type AnnouncementInput = z.output<typeof announcementSchema>;

/** The spots on the form where a message can show. Both date boxes share "period". */
export type AnnouncementField = "title" | "body" | "priority" | "areaIds" | "period" | "pdf";

/** Checks the form fields. On a problem: the first message, and the spot on the form it belongs to. */
export function parseAnnouncement(
  input: unknown,
): { ok: true; data: AnnouncementInput } | { ok: false; message: string; field?: AnnouncementField } {
  const parsed = announcementSchema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issue = parsed.error.issues[0];
  const key = issue?.path[0];
  const field =
    key === "periodStart" || key === "periodEnd" || key === "period" ? "period"
    : key === "title" || key === "body" || key === "priority" || key === "areaIds" ? key
    : undefined;
  return { ok: false, message: issue?.message ?? "Check the form and try again.", field };
}

/**
 * The fields from the form the browser sent. A missing text becomes "" (so the
 * schema gives its normal message); a file sent in a text field stays a file and is refused.
 * "areaIds" is there once for each area picked, so all of them are read.
 * In a post, each announcement's fields start with its number: "0.title", "1.title", ...
 */
export function announcementFields(form: FormData, prefix = "") {
  const field = (name: string) => form.get(prefix + name) ?? "";
  return {
    title: field("title"),
    body: field("body"),
    priority: field("priority"),
    areaIds: form.getAll(`${prefix}areaIds`),
    periodStart: field("periodStart"),
    periodEnd: field("periodEnd"),
  };
}

/** What the admin typed in the form. Days are the start of that day in Malaysia (ISO). */
export type AnnouncementDraft = Pick<Announcement, "title" | "body" | "priority" | "areaIds" | "periodStart" | "periodEnd"> & {
  /** A PDF the admin just picked, still in the browser. Absent when the PDF did not change. */
  pdfFile?: File;
};

/**
 * The other end of announcementFields: the browser packs the form into FormData (the format that
 * can carry a file) for a Server Action. Days go as "YYYY-MM-DD" in Malaysia time.
 */
export function announcementFormData(draft: AnnouncementDraft, { removePdf = false } = {}): FormData {
  const form = new FormData();
  writeDraft(form, draft, "");
  if (removePdf) form.set("removePdf", "true");
  return form;
}

function writeDraft(form: FormData, draft: AnnouncementDraft, prefix: string) {
  form.set(`${prefix}title`, draft.title);
  form.set(`${prefix}body`, draft.body);
  form.set(`${prefix}priority`, draft.priority);
  for (const id of draft.areaIds.length ? draft.areaIds : [ALL_AREAS]) form.append(`${prefix}areaIds`, id);
  form.set(`${prefix}periodStart`, draft.periodStart ? malaysiaDay(draft.periodStart) : "");
  form.set(`${prefix}periodEnd`, draft.periodEnd ? malaysiaDay(draft.periodEnd) : "");
  if (draft.pdfFile) form.set(`${prefix}pdf`, draft.pdfFile);
}

const POST_TOO_BIG = "The PDFs in one post can be 4 MB in total. Publish the extra one from the Announcements page.";

/**
 * Does this list of drafts fit in one post? At most 5 announcements, and 4 MB of PDFs together.
 * The Post tab asks before adding a draft, and the server asks again. null when it fits.
 */
export function postSizeProblem(drafts: { pdfFile?: { size: number } | null }[]): { message: string; field?: "pdf" } | null {
  if (drafts.length === 0) return { message: "Add at least one announcement." };
  if (drafts.length > MAX_POST_ANNOUNCEMENTS) return { message: `A post can have at most ${MAX_POST_ANNOUNCEMENTS} announcements.` };
  const pdfBytes = drafts.reduce((total, d) => total + (d.pdfFile?.size ?? 0), 0);
  if (pdfBytes > ANNOUNCEMENT_PDF_MAX_BYTES) return { message: POST_TOO_BIG, field: "pdf" };
  return null;
}

/** All the Post tab's queued announcements in one FormData: "count", then "0.title", "0.pdf", "1.title", ... */
export function postFormData(drafts: AnnouncementDraft[]): FormData {
  const form = new FormData();
  form.set("count", String(drafts.length));
  drafts.forEach((draft, i) => writeDraft(form, draft, `${i}.`));
  return form;
}

/** One checked announcement of a post, with its PDF file (its bytes are checked in the Server Action). */
export type PostItem = { data: AnnouncementInput; pdf: File | null };

/**
 * The server's check of a whole post. Every announcement must pass, or the post is refused as a
 * whole. Only the first "count" announcements are read; anything else in the form is ignored.
 */
export function parsePost(form: FormData): { ok: true; items: PostItem[] } | { ok: false; message: string } {
  const count = Number(form.get("count"));
  if (!Number.isInteger(count) || count < 1) return { ok: false, message: "Add at least one announcement." };
  if (count > MAX_POST_ANNOUNCEMENTS) return { ok: false, message: `A post can have at most ${MAX_POST_ANNOUNCEMENTS} announcements.` };

  const items: PostItem[] = [];
  for (let i = 0; i < count; i++) {
    const which = `Announcement ${i + 1}`;
    const parsed = parseAnnouncement(announcementFields(form, `${i}.`));
    if (!parsed.ok) return { ok: false, message: `${which}: ${parsed.message}` };
    const pdf = form.get(`${i}.pdf`);
    if (typeof pdf === "string") return { ok: false, message: `${which}: That file is not a PDF.` };
    items.push({ data: parsed.data, pdf });
  }

  const tooBig = postSizeProblem(items.map((item) => ({ pdfFile: item.pdf })));
  return tooBig ? { ok: false, message: tooBig.message } : { ok: true, items };
}

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

/**
 * Is this upload a PDF we can keep? `head` is the first bytes of the file.
 * Every real PDF starts with the letters "%PDF-". We check those bytes, not the name or the type
 * the browser claims, because both are easy to fake. Returns a message, or null when it is fine.
 */
export function pdfProblem(file: { size: number }, head: Uint8Array): string | null {
  if (file.size === 0) return "That PDF is empty.";
  if (file.size > ANNOUNCEMENT_PDF_MAX_BYTES) return "The PDF must be 4 MB or smaller.";
  if (!PDF_MAGIC.every((byte, i) => head[i] === byte)) return "That file is not a PDF.";
  return null;
}

// Control characters, and the invisible marks that can flip text direction ("report\u202Efdp.exe"
// shows as "reportexe.pdf").
const HIDDEN_CHARACTERS = /[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * The PDF's name as people will see it: no folder parts, no hidden characters, at most 120
 * characters, always ending in ".pdf". The file itself is stored under a random name.
 */
export function pdfDisplayName(raw: string): string {
  const last = raw.split(/[\\/]/).pop() ?? "";
  const clean = last.replace(HIDDEN_CHARACTERS, "").replace(/\s+/g, " ").trim();
  const base = clean.replace(/\.pdf$/i, "").trim().slice(0, 116).trim();
  return `${base || "Attachment"}.pdf`;
}
