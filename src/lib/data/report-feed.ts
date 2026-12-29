import type { Report, ReportAction, ReportCategory, ReportCounts, ReportCountsFeed, ReportsFeed } from "@/lib/types";

/**
 * Turns rows of public.reports into the Report shape the screens use.
 * No server-only import here, so the tests can load it; the database calls are in reports.ts, next to
 * this file.
 */

/** Cache tag for the public number of reports of each roadblock: a new report clears it (updateTag). */
export const REPORT_COUNTS_TAG = "report-counts";

/** The private storage bucket with the photo files (migration report_photos). */
export const REPORT_PHOTO_BUCKET = "report-photos";

/** "!inner" leaves out a report without any text. Our own form never makes one. */
export const REPORT_COLUMNS =
  "id, citizen_id, roadblock_id, reporter_name, reporter_email, road, area_id, created_at, viewed_at, focused_at, " +
  "report_entries!inner (category, observed_at, note, created_at, report_images (id, photo_no))";

/** Admins also get the log: who viewed or starred it. A citizen's page never asks for it, and the database would refuse. */
export const ADMIN_REPORT_COLUMNS = `${REPORT_COLUMNS}, report_logs (action, admin_name, created_at)`;

/** One report as Supabase sends it, with its texts and its log in order. The photos come in any order. */
export type ReportRow = {
  id: number;
  citizen_id: string;
  roadblock_id: string;
  reporter_name: string;
  reporter_email: string;
  road: string;
  area_id: string;
  created_at: string;
  viewed_at: string | null;
  focused_at: string | null;
  report_entries: {
    category: ReportCategory;
    observed_at: string;
    note: string;
    created_at: string;
    report_images: { id: string; photo_no: number }[];
  }[];
  report_logs?: { action: ReportAction; admin_name: string; created_at: string }[];
};

/** The number people see: 1001 → "RPT-1001". */
export const reportCode = (id: number) => `RPT-${id}`;

/** No ".jpg" at the end: src/proxy.ts, which keeps the session fresh, skips addresses that end like a file. */
const photoAddress = (id: string) => `/api/report-photos/${id}`;

const iso = (time: string) => new Date(time).toISOString();

export function toReport(row: ReportRow): Report {
  return {
    id: reportCode(row.id),
    userId: row.citizen_id,
    reporterName: row.reporter_name,
    reporterEmail: row.reporter_email,
    roadblockId: row.roadblock_id,
    road: row.road,
    areaId: row.area_id,
    createdAt: iso(row.created_at),
    viewed: row.viewed_at !== null,
    viewedAt: row.viewed_at === null ? undefined : iso(row.viewed_at),
    focused: row.focused_at !== null,
    focusedAt: row.focused_at === null ? undefined : iso(row.focused_at),
    entries: row.report_entries.map((e) => ({
      at: iso(e.created_at),
      observedAt: iso(e.observed_at),
      category: e.category,
      note: e.note,
      photos: e.report_images.toSorted((a, b) => a.photo_no - b.photo_no).map((photo) => photoAddress(photo.id)),
    })),
    log: row.report_logs?.map((l) => ({ at: iso(l.created_at), action: l.action, adminName: l.admin_name })),
  };
}

/** Rows of public.roadblock_report_counts → a list to look up by roadblock. */
export function toReportCounts(rows: { roadblock_id: string; total: number }[]): ReportCounts {
  return Object.fromEntries(rows.map((row) => [row.roadblock_id, row.total]));
}

/**
 * Loads reports, but never crashes the page. A failure must not look like "there are no reports", so
 * the screen gets "failed" and says so. The log line never tells whose reports they are.
 */
async function readReports(load: () => Promise<Report[]>, which: string): Promise<ReportsFeed> {
  try {
    return { status: "ok", reports: await load() };
  } catch {
    console.error(`[reports] could not read ${which}`);
    return { status: "failed" };
  }
}

export const readMyReports = (load: () => Promise<Report[]>) => readReports(load, "the reports of a citizen");
export const readAdminReports = (load: () => Promise<Report[]>) => readReports(load, "the reports for the admin pages");

/** The same for the public numbers. Without them, the screens show no number at all. */
export async function readReportCounts(load: () => Promise<ReportCounts>, now: number): Promise<ReportCountsFeed> {
  try {
    return { status: "ok", readAt: now, counts: await load() };
  } catch {
    console.error("[reports] could not read the number of reports");
    return { status: "failed", readAt: now };
  }
}
