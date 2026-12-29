import { z } from "zod";
import { REPORT_CATEGORIES } from "@/lib/mock-data";
import { REPORT_ACTIONS } from "@/lib/report-review";
import type { Report, ReportAction, Viewer } from "@/lib/types";

/**
 * Rules for a citizen report (FR-16). The form and the Server Action (src/lib/actions/reports.ts)
 * use the same ones, and the database checks the limits once more (migrations create_reports and
 * report_photos). At the end: the rules for an admin's review of reports (FR-04, FR-05).
 */

export const REPORT_NOTE_MIN = 15;
export const REPORT_NOTE_MAX = 500;
/** How many updates one report can get after its first text. */
export const MAX_UPDATES = 10;
/** Photos with one text: the first one, or an update. The browser makes each photo small first (src/lib/photo.ts). */
export const MAX_PHOTOS = 4;
export const PHOTO_MAX_BYTES = 1024 * 1024;
export const REPORT_CATEGORY_IDS = REPORT_CATEGORIES.map((c) => c.value);

const MINUTE = 60_000;
/** A phone clock may be a little fast. The database allows a bit more, so it never refuses what we accept. */
const CLOCK_SLACK = 5 * MINUTE;
const YEAR = 366 * 24 * 60 * MINUTE;

const PICK_ROADBLOCK = "Choose the roadblock you are reporting.";
const PICK_TIME = "When did you observe this?";
const PICK_CATEGORY = "Pick a category.";
const NOTE_TOO_SHORT = `Please describe the issue in at least ${REPORT_NOTE_MIN} characters.`;

/** What is wrong with the time the person saw it, or null when it is fine. */
export function observedProblem(value: string, now: number): string | null {
  const time = Date.parse(value);
  if (Number.isNaN(time)) return PICK_TIME;
  if (time > now + CLOCK_SLACK) return "That time is in the future.";
  if (time < now - YEAR) return "Pick a time in the last 12 months.";
  return null;
}

/** Counts characters like the database does. In JavaScript, "🚧".length is 2. */
const sizeOf = (text: string) => [...text].length;

const makeSchema = (now: () => number) =>
  z.object({
    roadblockId: z.string(PICK_ROADBLOCK).pipe(z.uuid(PICK_ROADBLOCK)),
    observedAt: z
      .string(PICK_TIME)
      .superRefine((value, ctx) => {
        const problem = observedProblem(value, now());
        if (problem) ctx.addIssue({ code: "custom", message: problem });
      })
      // The time box gives the person's own local time. From here on it is one exact moment.
      .transform((value) => new Date(value).toISOString()),
    category: z.enum(REPORT_CATEGORY_IDS, PICK_CATEGORY),
    note: z
      .string(NOTE_TOO_SHORT)
      .trim()
      .refine((text) => sizeOf(text) >= REPORT_NOTE_MIN, NOTE_TOO_SHORT)
      .refine((text) => sizeOf(text) <= REPORT_NOTE_MAX, `Keep it to ${REPORT_NOTE_MAX} characters or fewer.`),
  });
// z.object drops every field it does not list, so nobody can send who they are or "already viewed".

/** For the form. */
export const reportSchema = makeSchema(Date.now);
export type ReportFormValues = z.input<typeof reportSchema>;
export type ReportInput = z.output<typeof reportSchema>;

export const REPORT_NOT_SAVED = "We couldn't send your report. Try again.";

/** For the server: checks one report, and gives the first problem when it is wrong. */
export function parseReport(input: unknown, now = Date.now()): { ok: true; data: ReportInput } | { ok: false; message: string } {
  const parsed = makeSchema(() => now).safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issue = parsed.error.issues[0];
  return { ok: false, message: issue.path.length ? issue.message : REPORT_NOT_SAVED };
}

// ---------- The text and its photos on their way to the server ----------

/** In the browser: packs the checked form and its photos into FormData, the format that can carry files. */
export function reportFormData(values: ReportInput, photos: Blob[]): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  photos.forEach((photo, i) => form.append("photos", photo, `photo-${i + 1}.jpg`));
  return form;
}

/** On the server: the text fields again, to check with parseReport. */
export const reportFields = (form: FormData) => ({
  roadblockId: form.get("roadblockId"),
  observedAt: form.get("observedAt"),
  category: form.get("category"),
  note: form.get("note"),
});

const NOT_A_PHOTO = "One of the photos is not a real photo. Remove it and try again.";

/** On the server: the photos, when there are not too many. What is inside them is checked with photoProblem. */
export function reportPhotos(form: FormData): { ok: true; photos: File[] } | { ok: false; message: string } {
  const sent = form.getAll("photos");
  if (sent.length > MAX_PHOTOS) return { ok: false, message: `You can add up to ${MAX_PHOTOS} photos.` };
  const photos = sent.filter((item) => typeof item !== "string");
  return photos.length === sent.length ? { ok: true, photos } : { ok: false, message: NOT_A_PHOTO };
}

const JPG_MAGIC = [0xff, 0xd8, 0xff];

/**
 * Is this a photo we can keep? `head` is the first bytes of the file. Every JPG starts with FF D8 FF.
 * We check those bytes, not the name or the type the browser claims, because both are easy to fake.
 */
export function photoProblem(file: { size: number }, head: Uint8Array): string | null {
  if (file.size > PHOTO_MAX_BYTES) return "Each photo must be 1 MB or smaller.";
  if (!JPG_MAGIC.every((byte, i) => head[i] === byte)) return NOT_A_PHOTO;
  return null;
}

/** Why this person may not send a report, or null when they may. Admins review the reports, so they do not send any. */
export function reporterProblem(viewer: Viewer): string | null {
  if (viewer.role === "guest") return "Your session has ended. Sign in again to send your report.";
  if (viewer.role === "admin") return "Only citizens can send a report.";
  return null;
}

/** How many more updates this report can get. Its first text is not an update. */
export const updatesLeft = (report: Report) => Math.max(0, MAX_UPDATES + 1 - report.entries.length);

// ---------- An admin's review ----------

/** How many reports one review can change, for example when an admin stars all the selected ones. */
export const MAX_REVIEW = 200;
export const REVIEW_NOT_SAVED = "We couldn't save that. Try again.";

const reviewSchema = z.object({
  // "RPT-1001" on the screen is 1001 in the database.
  ids: z
    .array(z.string().regex(/^RPT-\d{4,15}$/).transform((id) => Number(id.slice(4))))
    .min(1)
    .max(MAX_REVIEW, `Choose at most ${MAX_REVIEW} reports at a time.`),
  action: z.enum(REPORT_ACTIONS),
});

/** For the server: checks what an admin asked for. Only "too many" can happen in our own screens, so only that has its own message. */
export function parseReview(input: unknown): { ok: true; data: { ids: number[]; action: ReportAction } } | { ok: false; message: string } {
  const parsed = reviewSchema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const tooMany = parsed.error.issues.find((issue) => issue.code === "too_big");
  return { ok: false, message: tooMany?.message ?? REVIEW_NOT_SAVED };
}
