import type { LrtNetwork, StationFeed, StationLink } from "@/lib/types";
import { fromPosition, type GeoLine, type GeoPoint } from "./geojson";

/**
 * Turns rows of public.stations and public.station_links into the LRT line the screens use.
 * No server-only import here, so the tests can load it; the database call itself is in
 * stations.ts, next to this file.
 */

/** Cache tag for the stations and the line: saving a station clears it (updateTag). */
export const STATIONS_TAG = "stations";

/** The columns we read. Who changed a station (updated_by) is not readable, so it is not here. */
export const STATION_COLUMNS = "code, name, location, nearby, interchange, depot, provisional, opening_unknown, stage, updated_at";
export const STATION_LINK_COLUMNS = "from_station, to_station, route, path";

/** One station as Supabase sends it. The stage is null while there is no update. */
export type StationRow = {
  code: string;
  name: string;
  location: GeoPoint;
  nearby: string[];
  interchange: boolean;
  depot: boolean;
  provisional: boolean;
  opening_unknown: boolean;
  stage: number | null;
  updated_at: string | null;
};

/** One piece of line as Supabase sends it. */
export type StationLinkRow = {
  from_station: string;
  to_station: string;
  route: StationLink["route"];
  path: GeoLine;
};

/** Database rows → the LRT line, in the same order. */
export function toNetwork(stations: StationRow[], links: StationLinkRow[]): LrtNetwork {
  // The table always has stations. None at all means something is wrong, so say so instead of showing an empty line.
  if (!stations.length) throw new Error("there are no stations");
  return {
    stations: stations.map((s) => ({
      code: s.code,
      name: s.name,
      ...fromPosition(s.location.coordinates),
      nearby: s.nearby,
      interchange: s.interchange,
      depot: s.depot,
      provisional: s.provisional,
      openingUnknown: s.opening_unknown,
      update: s.stage === null || s.updated_at === null ? undefined : { stage: s.stage, updatedAt: new Date(s.updated_at).toISOString() },
    })),
    links: links.map((l) => ({ from: l.from_station, to: l.to_station, route: l.route, path: l.path.coordinates.map(fromPosition) })),
  };
}

/**
 * Loads the line, but never crashes the page: when the database can't be reached, the screens get
 * { status: "failed" } and say so. The map still opens, with its roadblocks.
 */
export async function readStationFeed(load: () => Promise<LrtNetwork>): Promise<StationFeed> {
  try {
    return { status: "ok", ...(await load()) };
  } catch {
    console.error("[stations] could not read the LRT line");
    return { status: "failed" };
  }
}
