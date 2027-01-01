import "server-only";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { AlertFeed, AnnouncementAlert } from "@/lib/types";
import { alertReaderProblem } from "@/lib/validation/alerts";
import { ALERT_COLUMNS, readAlerts, toAlert, type AlertRow } from "./alert-feed";
import { ANNOUNCEMENT_PDF_BUCKET } from "./announcement-feed";
import { getViewer } from "./viewer";

/** The bell shows the latest ones. */
const MAX_ALERTS = 50;

async function loadAlerts(userId: string): Promise<AnnouncementAlert[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notifications")
    .select(ALERT_COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(MAX_ALERTS)
    .overrideTypes<AlertRow[], { merge: false }>();
  if (error) throw new Error(`alerts query failed (${error.code})`);
  const bucket = supabase.storage.from(ANNOUNCEMENT_PDF_BUCKET);
  return data.map((row) => toAlert(row, (path) => bucket.getPublicUrl(path).data.publicUrl));
}

/**
 * The alerts of the signed-in citizen, newest first; null for guests and admins, who have none.
 * They are private, so never in the shared cache ("use cache"): read for each visit, with the person's
 * own login. Row Level Security also gives each person only their own rows.
 */
export async function getMyAlerts(): Promise<AlertFeed | null> {
  await connection();
  const viewer = await getViewer();
  // Asking for the guest again only tells TypeScript that viewer.id exists from here on.
  if (alertReaderProblem(viewer) || viewer.role === "guest") return null;
  return readAlerts(viewer.id, () => loadAlerts(viewer.id));
}
