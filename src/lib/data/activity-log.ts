import "server-only";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { ActivityFeed, ActivityItem } from "@/lib/types";
import { ACTIVITY_COLUMNS, readActivity, toActivityItem, type ActivityRow } from "./activity-feed";
import { requireAdmin } from "./admin";

/** How many lines the dashboard shows. */
const NEWEST = 12;

/**
 * What the admins did last, newest first. Only for an admin who typed the 6-digit code; anyone else
 * gets an error here, and the database checks it again. The database writes these lines by itself
 * (migration create_activity_log), so there is no action here to add one.
 */
async function loadActivity(): Promise<ActivityItem[]> {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("activity_log")
    .select(ACTIVITY_COLUMNS)
    .order("id", { ascending: false })
    .limit(NEWEST)
    .overrideTypes<ActivityRow[], { merge: false }>();
  if (error) throw new Error(`activity log failed (${error.code})`);
  return data.map(toActivityItem);
}

/** For the dashboard: the newest lines on each visit, or { status: "failed" } with no crash. */
export async function getActivity(): Promise<ActivityFeed> {
  await connection();
  return readActivity(loadActivity);
}
