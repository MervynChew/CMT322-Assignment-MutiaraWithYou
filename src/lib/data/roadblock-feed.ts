import { polylineLength } from "@/lib/geo";
import { SITE_IMAGES } from "@/lib/mock-data";
import { malaysiaDayEnd, malaysiaMidnight } from "@/lib/time";
import type { ArchivedRoadblock, ClosureType, LatLng, PastRoadblockFeed, Roadblock, RoadblockFeed, TravelMode } from "@/lib/types";
import type { RoadblockChange, RoadblockInput } from "@/lib/validation/roadblock";

/**
 * Turns rows of public.roadblocks into the Roadblock shape the screens use, and a checked roadblock
 * back into columns. The database (PostGIS) stores longitude first, the map (Leaflet) uses latitude
 * first: they are swapped here and nowhere else.
 * No server-only import here, so the tests can load it; the database call itself is in
 * roadblocks.ts, next to this file.
 */

/** Cache tag for the public list: posting a roadblock clears it (updateTag). */
export const ROADBLOCKS_TAG = "roadblocks";

/**
 * The columns we read, with the drawn lines of each roadblock. Always list them: "*" is refused,
 * because the database does not let the website read created_by (an account id).
 */
export const ROADBLOCK_COLUMNS =
  "id, road, area_id, pin, closure, modes, radius_m, status, start_date, end_date, closes_at, reopens_at, " +
  "phase_index, description, detour_note, detour_path, detour_roads, photo, updated_at, " +
  "roadblock_segments (id, kind, road, path, modes)";

/** A past roadblock also has: why it came off the map, when, and which admin did it. */
export const PAST_ROADBLOCK_COLUMNS = `${ROADBLOCK_COLUMNS}, archive_reason, archived_at, archived_by_name`;

/** GeoJSON, a standard way to write places: [longitude, latitude]. */
type Position = [number, number];
type GeoPoint = { type: "Point"; coordinates: Position };
type GeoLine = { type: "LineString"; coordinates: Position[] };

/** One row as Supabase sends it. Dates are "YYYY-MM-DD", times "HH:mm:ss", updated_at a full time. */
export type RoadblockRow = {
  id: string;
  road: string;
  area_id: string;
  pin: GeoPoint;
  closure: ClosureType;
  modes: TravelMode[];
  radius_m: number;
  status: Roadblock["status"];
  start_date: string;
  end_date: string;
  closes_at: string | null;
  reopens_at: string | null;
  phase_index: number;
  description: string;
  detour_note: string;
  detour_path: GeoLine | null;
  detour_roads: string[];
  photo: number;
  updated_at: string;
  roadblock_segments: { id: string; kind: ClosureType; road: string; path: GeoLine; modes: TravelMode[] | null }[];
};

export type PastRoadblockRow = RoadblockRow & {
  archive_reason: ArchivedRoadblock["reason"];
  archived_at: string;
  archived_by_name: string;
};

const fromPosition = ([lng, lat]: Position): LatLng => ({ lat, lng });
/** Six digits after the dot is about 10 cm on the ground: enough, and it keeps lines short. */
const round = (degrees: number) => Number(degrees.toFixed(6));
const toPosition = ({ lat, lng }: LatLng): Position => [round(lng), round(lat)];
const toLine = (path: LatLng[]): GeoLine => ({ type: "LineString", coordinates: path.map(toPosition) });

/** One database row → one Roadblock. */
export function toRoadblock(row: RoadblockRow): Roadblock {
  const detour = row.detour_path?.coordinates.map(fromPosition);
  return {
    id: row.id,
    road: row.road,
    areaId: row.area_id,
    ...fromPosition(row.pin.coordinates),
    closure: row.closure,
    modes: row.modes,
    radiusM: row.radius_m,
    status: row.status,
    startDate: malaysiaMidnight(row.start_date),
    endDate: malaysiaDayEnd(row.end_date),
    dailyWindow: row.closes_at && row.reopens_at ? { start: row.closes_at.slice(0, 5), end: row.reopens_at.slice(0, 5) } : undefined,
    phaseIndex: row.phase_index,
    segments: row.roadblock_segments.map((s) => {
      const path = s.path.coordinates.map(fromPosition);
      return { id: s.id, kind: s.kind, road: s.road, path, lengthM: Math.round(polylineLength(path)), modes: s.modes ?? undefined };
    }),
    description: row.description,
    detour: row.detour_note,
    detourRoute: detour && { path: detour, roads: row.detour_roads, lengthM: Math.round(polylineLength(detour)) },
    image: SITE_IMAGES[row.photo] ?? SITE_IMAGES[0],
    lastUpdated: new Date(row.updated_at).toISOString(),
  };
}

/** One row of a past roadblock → the shape of "Past roadblocks" in the Post tab. */
export function toPastRoadblock(row: PastRoadblockRow): ArchivedRoadblock {
  return { roadblock: toRoadblock(row), reason: row.archive_reason, at: new Date(row.archived_at).toISOString(), by: row.archived_by_name };
}

/** A checked roadblock → the columns that the database function publish_post reads. */
export function toRoadblockPayload(rb: RoadblockInput) {
  return {
    road: rb.road,
    area_id: rb.areaId,
    pin: { type: "Point", coordinates: toPosition(rb) } satisfies GeoPoint,
    closure: rb.closure,
    modes: rb.modes,
    radius_m: rb.radiusM,
    status: rb.status,
    start_date: rb.startDay,
    end_date: rb.endDay,
    closes_at: rb.dailyWindow?.start ?? null,
    reopens_at: rb.dailyWindow?.end ?? null,
    phase_index: rb.phaseIndex,
    description: rb.description,
    detour_note: rb.detour,
    detour_path: rb.detourRoute && toLine(rb.detourRoute.path),
    detour_roads: rb.detourRoute?.roads ?? [],
    photo: rb.photo,
    segments: rb.segments.map((s) => ({ kind: s.kind, road: s.road, path: toLine(s.path), modes: s.modes ?? null })),
  };
}

/** One checked change → what publish_post reads: the kind, which roadblock, and its details. */
export function toChangePayload(change: RoadblockChange) {
  if (change.kind === "add") return { kind: change.kind, roadblock: toRoadblockPayload(change.roadblock) };
  if (change.kind === "remove") return { kind: change.kind, id: change.id };
  return { kind: change.kind, id: change.id, roadblock: toRoadblockPayload(change.roadblock) };
}

/** The error code of publish_post when a roadblock is no longer where the post expects it. */
export const STALE_CHANGE = "P0002";

/**
 * The message for that error: another admin took the roadblock off the map, or put it back, first.
 * `rows` is how the roadblocks of this post are in the database now, so we can name the road.
 */
export function staleChangeMessage(changes: RoadblockChange[], rows: { id: string; road: string; archive_reason: string | null }[]): string {
  const found = changes.flatMap((change) => {
    const row = change.kind === "add" ? undefined : rows.find((r) => r.id === change.id);
    if (!row) return [];
    const offMap = row.archive_reason !== null;
    // A restore needs a roadblock that is off the map; every other change needs one that is on it.
    if (offMap === (change.kind === "restore")) return [];
    return [`${row.road} is already ${offMap ? "off" : "on"} the public map.`];
  });
  const what = found.length ? found.join(" ") : "Another admin changed one of these roadblocks a moment ago.";
  return `${what} Undo that change on the receipt, then post again.`;
}

/**
 * The start date decides: upcoming before it, active from that day. Nobody has to change it by hand,
 * and a road that is still open never shows as active. Completed works stay completed.
 */
export function currentStatus(rb: Roadblock, now: number): Roadblock {
  if (rb.status === "completed") return rb;
  const status = Date.parse(rb.startDate) > now ? "scheduled" : "active";
  return rb.status === status ? rb : { ...rb, status };
}

/**
 * Loads the list, but never crashes the page. If the database can't be reached, the screens get
 * "failed" and say so. They must not show an empty map as if every road were open.
 */
export async function readRoadblockFeed(load: () => Promise<Roadblock[]>, now: number): Promise<RoadblockFeed> {
  try {
    return { status: "ok", readAt: now, roadblocks: (await load()).map((rb) => currentStatus(rb, now)) };
  } catch {
    console.error("[roadblocks] could not read the roadblocks");
    return { status: "failed", readAt: now };
  }
}

/** The same for the past roadblocks. */
export async function readPastRoadblockFeed(load: () => Promise<ArchivedRoadblock[]>, now: number): Promise<PastRoadblockFeed> {
  try {
    return { status: "ok", readAt: now, past: (await load()).map((a) => ({ ...a, roadblock: currentStatus(a.roadblock, now) })) };
  } catch {
    console.error("[roadblocks] could not read the past roadblocks");
    return { status: "failed", readAt: now };
  }
}
