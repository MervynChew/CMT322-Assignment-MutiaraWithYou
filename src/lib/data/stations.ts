import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { createPublicClient } from "@/lib/supabase/public";
import type { LrtNetwork, StationFeed } from "@/lib/types";
import {
  readStationFeed,
  STATION_COLUMNS,
  STATION_LINK_COLUMNS,
  STATIONS_TAG,
  toNetwork,
  type StationLinkRow,
  type StationRow,
} from "./station-feed";

/**
 * The LRT line: the stations with their places and stages (public.stations), and the line between them
 * (public.station_links).
 * Everyone may read both (guests too), so there is no role check here: the database rules "Anyone can
 * read stations" and "Anyone can read the line" allow it, and who changed a station is not readable.
 *
 * Kept in the shared Next.js cache, because it is the same for everyone. Saving a station clears it
 * at once (updateTag); a change made in the Supabase dashboard shows within about a minute.
 * It throws when the database fails, so a failure is never kept in the cache.
 */
async function loadStations(): Promise<LrtNetwork> {
  "use cache";
  cacheTag(STATIONS_TAG);
  cacheLife("minutes");

  const supabase = createPublicClient();
  const [stations, links] = await Promise.all([
    supabase.from("stations").select(STATION_COLUMNS).order("sort_order").overrideTypes<StationRow[], { merge: false }>(),
    supabase.from("station_links").select(STATION_LINK_COLUMNS).order("sort_order").overrideTypes<StationLinkRow[], { merge: false }>(),
  ]);
  if (stations.error) throw new Error(`stations query failed (${stations.error.code})`);
  if (links.error) throw new Error(`station_links query failed (${links.error.code})`);
  return toNetwork(stations.data, links.data);
}

/**
 * For pages: the LRT line, or { status: "failed" } with no crash.
 * connection() makes it run for each visit (inside a <Suspense> boundary), not once at build time.
 */
export async function getStations(): Promise<StationFeed> {
  await connection();
  return readStationFeed(loadStations);
}
