import { malaysiaMidnight } from "@/lib/time";
import type { Announcement, AnnouncementFeed } from "@/lib/types";

/**
 * Turns rows of public.announcements into the Announcement shape the screens use.
 * No server-only import here, so the tests can load it; the database call itself is in
 * announcements.ts, next to this file.
 */

/** The storage bucket that holds announcement PDFs (migration create_announcements). */
export const ANNOUNCEMENT_PDF_BUCKET = "announcement-pdfs";
/** Cache tag for the announcement list: a change to an announcement clears it (updateTag). */
export const ANNOUNCEMENTS_TAG = "announcements";

/** The columns we read. Nothing private is in this table, so guests may read all of them. */
export const ANNOUNCEMENT_COLUMNS = "id, title, body, priority, area_ids, period_start, period_end, pdf_path, pdf_name, author_name, created_at";

/** One row as Supabase sends it. Dates are "YYYY-MM-DD"; created_at is a full time. */
export type AnnouncementRow = {
  id: string;
  title: string;
  body: string;
  priority: Announcement["priority"];
  area_ids: string[];
  period_start: string | null;
  period_end: string | null;
  pdf_path: string | null;
  pdf_name: string | null;
  author_name: string;
  created_at: string;
};

/** One database row → one Announcement. `publicUrl` gives the PDF's public link from its path. */
export function toAnnouncement(row: AnnouncementRow, publicUrl: (path: string) => string): Announcement {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    priority: row.priority,
    areaIds: row.area_ids,
    // Same format as new Date().toISOString(), so the "new since you looked" badge compares correctly.
    date: new Date(row.created_at).toISOString(),
    periodStart: row.period_start ? malaysiaMidnight(row.period_start) : undefined,
    periodEnd: row.period_end ? malaysiaMidnight(row.period_end) : undefined,
    pdfName: row.pdf_path && row.pdf_name ? row.pdf_name : undefined,
    pdfUrl: row.pdf_path && row.pdf_name ? publicUrl(row.pdf_path) : undefined,
    author: row.author_name,
  };
}

/**
 * Loads the list, but never crashes the page: if the database can't be reached, the screens get
 * { status: "failed" } and show a friendly message instead (CLAUDE.md: announcements must still load
 * when a service is down, and must never be made up).
 */
export async function readFeed(load: () => Promise<Announcement[]>): Promise<AnnouncementFeed> {
  try {
    return { status: "ok", announcements: await load() };
  } catch {
    console.error("[announcements] could not read the announcement list");
    return { status: "failed" };
  }
}
