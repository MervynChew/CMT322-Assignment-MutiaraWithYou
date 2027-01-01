import type { AlertFeed, AnnouncementAlert } from "@/lib/types";
import { ANNOUNCEMENT_COLUMNS, toAnnouncement, type AnnouncementRow } from "./announcement-feed";

/**
 * Turns rows of public.notifications into the alerts of the bell. No server-only import here, so the
 * tests can load it; the database call is in alerts.ts, next to this file.
 */

/** Each alert with its announcement as it is now, so an edited one shows its newest text. */
export const ALERT_COLUMNS = `kind, created_at, read_at, announcements!inner (${ANNOUNCEMENT_COLUMNS})`;

export type AlertRow = {
  kind: AnnouncementAlert["kind"];
  created_at: string;
  read_at: string | null;
  announcements: AnnouncementRow;
};

/** One database row → one alert. `publicUrl` gives the PDF's public link from its path. */
export function toAlert(row: AlertRow, publicUrl: (path: string) => string): AnnouncementAlert {
  return {
    kind: row.kind,
    // Kept exactly as the database wrote it. new Date() would cut it to milliseconds, and then "mark
    // everything up to this time" would just miss this alert.
    at: row.created_at,
    read: row.read_at !== null,
    announcement: toAnnouncement(row.announcements, publicUrl),
  };
}

/**
 * Loads the alerts, but never crashes the page. A failure must not look like "no alerts", so the bell
 * gets "failed" and says so. The log line never tells whose alerts they are.
 */
export async function readAlerts(userId: string, load: () => Promise<AnnouncementAlert[]>): Promise<AlertFeed> {
  try {
    return { status: "ok", userId, alerts: await load() };
  } catch {
    console.error("[alerts] could not read the alerts of a citizen");
    return { status: "failed", userId };
  }
}
