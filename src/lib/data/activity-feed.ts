import { STATION_STAGES } from "@/lib/stations";
import type { ActivityFeed, ActivityItem } from "@/lib/types";

/**
 * Turns the lines of the database table activity_log into the sentences the dashboard shows.
 * No server-only import here, so the tests can load it; the database call is in activity-log.ts, next
 * to this file.
 */

/** Everything the dashboard needs. Not the account id of the admin: the database would refuse it. */
export const ACTIVITY_COLUMNS = "id, subject, action, title, stage, admin_name, created_at";

/** The same actions as the check in the migration create_activity_log. */
export type ActivityRow = { id: number; title: string; admin_name: string; created_at: string } & (
  | { subject: "roadblock"; action: "added" | "edited" | "done" | "removed" | "restored"; stage: null }
  | { subject: "announcement"; action: "published" | "edited" | "deleted"; stage: null }
  | { subject: "station"; action: "stage"; stage: number }
  | { subject: "station"; action: "cleared"; stage: null }
);

function sentence(row: ActivityRow) {
  if (row.subject === "station") return `${row.title} station: ${row.action === "stage" ? STATION_STAGES[row.stage] : "stage cleared"}`;
  const subject = row.subject === "roadblock" ? "Roadblock" : "Announcement";
  return `${subject} ${row.action === "done" ? "marked as done" : row.action}: ${row.title}`;
}

export const toActivityItem = (row: ActivityRow): ActivityItem => ({
  id: row.id,
  subject: row.subject,
  text: sentence(row),
  adminName: row.admin_name,
  at: new Date(row.created_at).toISOString(),
});

/** The lines, or { status: "failed" }: then the dashboard says so, and does not crash. */
export async function readActivity(load: () => Promise<ActivityItem[]>): Promise<ActivityFeed> {
  try {
    return { status: "ok", items: await load() };
  } catch {
    console.error("[activity] could not read the recent activity");
    return { status: "failed" };
  }
}
