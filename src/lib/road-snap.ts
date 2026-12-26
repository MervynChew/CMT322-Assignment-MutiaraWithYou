import type { LatLng } from "./types";

/**
 * Shapes and small helpers for the admin's road drawing tool, used by both the page and our server.
 * The call to the road map service itself lives in src/lib/road-service.ts (server only),
 * and the page reaches it through the Server Action in src/lib/actions/road.ts.
 *
 * The admin decides the way: every click must be on a road, and between two clicks the line
 * follows that road directly. If the road does not go directly from one click to the next
 * (there is a turn or another street in between), the admin clicks it. Nothing picks another
 * street for them.
 */

/**
 * A click further than this from the middle of a road is not on the road (it is on a building or
 * open land). A road lane is about 3.5 m wide, so even a wide road's surface is within this distance.
 */
export const MAX_SNAP_M = 20;
/** Longest stretch a single closure segment may cover. */
export const MAX_SEGMENT_M = 3000;
/** A road piece this short is only a link at a junction, not another street (see staysOnClickedRoads). */
export const SHORT_LINK_M = 15;

/**
 * Why a point could not be used. "not-direct": the road does not go straight from the last click
 * to this one. "session" and "input" come from our own server checks.
 */
export type RoadErrorCode = "off-road" | "not-direct" | "network" | "session" | "input";
export type RoadFailure = { ok: false; code: RoadErrorCode; message: string };
/** What every road Server Action returns: never a thrown error, because Next.js hides those messages in production. */
export type RoadResult<T> = { ok: true; value: T } | RoadFailure;

/** A click moved onto the middle of the road under it. */
export type SnappedPoint = {
  point: LatLng;
  /** The road's name ("" when the road has none). */
  road: string;
  /** How far the click was from the middle of the road, in metres. */
  offsetM: number;
  /** Other road spots near the click, e.g. the other side of a divided road. */
  alternatives: LatLng[];
};

/**
 * One piece of the line: the road between the last click and the new one, as the road really runs.
 * `end` is the new click (or a spot beside it on the same road), and `roads` the road names on the way.
 */
export type RoadPiece = { path: LatLng[]; lengthM: number; roads: string[]; end: LatLng };

/**
 * Does the road go directly from one click to the next? `straightM` is the straight-line distance
 * between the clicks, `roadM` the distance along the road. A road that bends a little is fine;
 * one that is much longer goes another way round (a turn the admin did not click), so it is refused.
 */
export function followsDirectly(straightM: number, roadM: number): boolean {
  return roadM <= Math.max(straightM * 1.5, straightM + 70);
}

/**
 * Does the line between two clicks use only the road under the last click and the road under the
 * new click? `steps` is the road service's list of the way, one step per road: the first step is
 * the road at the last click, and the last step is the road at the new click. Any other street
 * (longer than a junction link) means the computer chose a way round, so the piece is refused
 * and the admin clicks that street themselves.
 */
export function staysOnClickedRoads(steps: { name: string; distance: number }[]): boolean {
  if (!steps.length) return false;
  const clicked = new Set([steps[0].name.trim(), steps[steps.length - 1].name.trim()]);
  return steps.every((s) => s.distance <= SHORT_LINK_M || clicked.has(s.name.trim()));
}

/**
 * Is a click on a road? `offsetM` is how far it is from the middle of the nearest road,
 * or null when the road service found no road near it. The answer is a message, or null when fine.
 */
export function roadClickProblem(offsetM: number | null): string | null {
  const advice = "Click on the road itself, not on a building or open land.";
  if (offsetM === null) return `That point isn't on a road. ${advice}`;
  if (offsetM > MAX_SNAP_M) return `That point isn't on a road (${Math.round(offsetM)} m from the nearest road). ${advice}`;
  return null;
}

/** Most frequent road name along a drawn segment. */
export function dominantRoad(roads: string[]): string {
  const counts = new Map<string, number>();
  for (const r of roads) if (r) counts.set(r, (counts.get(r) ?? 0) + 1);
  let best = "";
  let max = 0;
  for (const [r, n] of counts) if (n > max) [best, max] = [r, n];
  return best || "Unnamed road";
}

/** Drops consecutive duplicates and rounds to ~1 m so stored paths stay small. */
export function compactPath(path: LatLng[]): LatLng[] {
  const out: LatLng[] = [];
  for (const p of path) {
    const q = { lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5) };
    const last = out[out.length - 1];
    if (!last || last.lat !== q.lat || last.lng !== q.lng) out.push(q);
  }
  return out;
}
