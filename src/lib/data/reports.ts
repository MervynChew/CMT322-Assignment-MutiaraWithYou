import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";
import type { Report, ReportCounts, ReportCountsFeed, ReportsFeed } from "@/lib/types";
import { requireAdmin } from "./admin";
import {
  ADMIN_REPORT_COLUMNS,
  readAdminReports,
  readMyReports,
  readReportCounts,
  REPORT_COLUMNS,
  REPORT_COUNTS_TAG,
  toReport,
  toReportCounts,
  type ReportRow,
} from "./report-feed";
import { getViewer } from "./viewer";

/** "My reports" shows the latest ones. Older ones stay in the database. */
const MAX_MY_REPORTS = 200;
/** The admin pages load the latest ones. 1000 is also the most Supabase sends in one answer. */
const MAX_ADMIN_REPORTS = 1000;

/**
 * The reports of the signed-in citizen, newest first, each with its texts.
 * Never in the shared cache ("use cache"): that is the same for everybody. So it is read for each
 * visit, with the person's own login. Row Level Security also gives each citizen only their own rows.
 */
async function loadMyReports(): Promise<Report[]> {
  const viewer = await getViewer();
  if (viewer.role !== "public") return []; // guests and admins have none
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reports")
    .select(REPORT_COLUMNS)
    .eq("citizen_id", viewer.id)
    .order("created_at", { ascending: false })
    .order("entry_no", { referencedTable: "report_entries" })
    .limit(MAX_MY_REPORTS)
    .overrideTypes<ReportRow[], { merge: false }>();
  if (error) throw new Error(`reports query failed (${error.code})`);
  return data.map(toReport);
}

/** For the Reports page: the person's own reports, or { status: "failed" } with no crash. */
export async function getMyReports(): Promise<ReportsFeed> {
  await connection();
  return readMyReports(loadMyReports);
}

/**
 * The reports of all citizens, newest first, each with its texts and its log. Only for an admin who
 * typed the 6-digit code; anyone else gets an error here, and no rows from the database either.
 * They hold names and emails, so never in the shared cache ("use cache").
 */
async function loadAdminReports(): Promise<Report[]> {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reports")
    .select(ADMIN_REPORT_COLUMNS)
    .order("created_at", { ascending: false })
    .order("entry_no", { referencedTable: "report_entries" })
    .order("id", { referencedTable: "report_logs" })
    .limit(MAX_ADMIN_REPORTS)
    .overrideTypes<ReportRow[], { merge: false }>();
  if (error) throw new Error(`all reports query failed (${error.code})`);
  return data.map(toReport);
}

/** For the dashboard and the admin Reports page: all reports, or { status: "failed" } with no crash. */
export async function getAdminReports(): Promise<ReportsFeed> {
  await connection();
  return readAdminReports(loadAdminReports);
}

/** For the profile: how many reports this citizen has sent. null when it can't be read. */
export async function getMyReportCount(): Promise<number | null> {
  await connection();
  const viewer = await getViewer();
  if (viewer.role !== "public") return null;
  const supabase = await createClient();
  // head: true asks only for the number, not for the reports themselves.
  const { count, error } = await supabase.from("reports").select("id", { count: "exact", head: true }).eq("citizen_id", viewer.id);
  if (error) console.error(`[reports] could not count the reports of a citizen: code=${error.code || "none"}`);
  return error ? null : count;
}

/**
 * How many reports each roadblock on the map has. Everyone may read these numbers, guests too, and
 * they say nothing about who sent a report. So they may be kept in the shared cache. A new report
 * clears it at once (updateTag).
 */
async function loadReportCounts(): Promise<ReportCounts> {
  "use cache";
  cacheTag(REPORT_COUNTS_TAG);
  cacheLife("minutes");

  const { data, error } = await createPublicClient()
    .from("roadblock_report_counts")
    .select("roadblock_id, total")
    .overrideTypes<{ roadblock_id: string; total: number }[], { merge: false }>();
  if (error) throw new Error(`report counts query failed (${error.code})`);
  return toReportCounts(data);
}

/** For the home page and the map. */
export async function getReportCounts(): Promise<ReportCountsFeed> {
  await connection();
  return readReportCounts(loadReportCounts, Date.now());
}
