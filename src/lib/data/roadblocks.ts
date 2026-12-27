import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";
import type { ArchivedRoadblock, PastRoadblockFeed, Roadblock, RoadblockFeed } from "@/lib/types";
import { requireAdmin } from "./admin";
import {
  PAST_ROADBLOCK_COLUMNS,
  readPastRoadblockFeed,
  readRoadblockFeed,
  ROADBLOCK_COLUMNS,
  ROADBLOCKS_TAG,
  toPastRoadblock,
  toRoadblock,
  type PastRoadblockRow,
  type RoadblockRow,
} from "./roadblock-feed";

/** Far more than Penang has at one time; it only stops one page from growing without end. */
const MAX_ROADBLOCKS = 500;
/** The Post tab shows the latest past roadblocks. Older ones stay in the database. */
const MAX_PAST_ROADBLOCKS = 200;

/**
 * The roadblocks on the public map, last changed first, each with its drawn lines.
 * Everyone may read them (guests too), so there is no role check here: the database rule "Guests can
 * see roadblocks on the map" allows it, and hides the past ones.
 *
 * Kept in the shared Next.js cache, because it is the same for everyone. Posting clears it at once
 * (updateTag); a change made in the Supabase dashboard shows within about a minute.
 * It throws when the database fails, so a failure is never kept in the cache.
 */
async function loadRoadblocks(): Promise<Roadblock[]> {
  "use cache";
  cacheTag(ROADBLOCKS_TAG);
  cacheLife("minutes");

  const { data, error } = await createPublicClient()
    .from("roadblocks")
    .select(ROADBLOCK_COLUMNS)
    .is("archive_reason", null)
    .order("updated_at", { ascending: false })
    .order("sort_order", { referencedTable: "roadblock_segments" })
    .limit(MAX_ROADBLOCKS)
    .overrideTypes<RoadblockRow[], { merge: false }>();
  if (error) throw new Error(`roadblocks query failed (${error.code})`);
  return data.map(toRoadblock);
}

/**
 * For pages: the roadblocks, or { status: "failed" } with no crash.
 * connection() makes it run for each visit, not once at build time. The clock is read outside the
 * cached part, so an upcoming closure turns active at midnight even while the list is cached.
 */
export async function getRoadblocks(): Promise<RoadblockFeed> {
  await connection();
  return readRoadblockFeed(loadRoadblocks, Date.now());
}

/**
 * The past roadblocks: off the public map, the last one first. Only for an admin who typed the
 * 6-digit code; anyone else gets an error here, and no rows from the database either.
 * Never in the shared cache ("use cache"): that is the same for everybody. So it is read for each
 * visit, with the admin's own login.
 */
async function loadPastRoadblocks(): Promise<ArchivedRoadblock[]> {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("roadblocks")
    .select(PAST_ROADBLOCK_COLUMNS)
    .not("archive_reason", "is", null)
    .order("archived_at", { ascending: false })
    .order("sort_order", { referencedTable: "roadblock_segments" })
    .limit(MAX_PAST_ROADBLOCKS)
    .overrideTypes<PastRoadblockRow[], { merge: false }>();
  if (error) throw new Error(`past roadblocks query failed (${error.code})`);
  return data.map(toPastRoadblock);
}

/** For admin pages: the past roadblocks, or { status: "failed" } with no crash. */
export async function getPastRoadblocks(): Promise<PastRoadblockFeed> {
  await connection();
  return readPastRoadblockFeed(loadPastRoadblocks, Date.now());
}
