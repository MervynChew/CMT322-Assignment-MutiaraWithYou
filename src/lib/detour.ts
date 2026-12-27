import { distanceToPolyline, formatDistance, haversine } from "./geo";
import type { ClosureSegment, DetourRoute, LatLng, Roadblock } from "./types";

/**
 * Rules for the detour: the way round a roadblock. The admin draws it by clicking along real
 * roads (every click must be on a road), and the line joins the clicks in order.
 * The admin tool, the audit receipt and the public map all use these rules, so they agree.
 */

/** The parts of a drawn stretch these rules look at. */
type ClosedLine = Pick<ClosureSegment, "kind" | "path">;

/** Every part of a detour stays this close to the roadblock pin (the blocked zone is at most 1 km). */
export const DETOUR_REACH_M = 2000;
/** The whole detour can be at most this long. */
export const DETOUR_MAX_M = 8000;

/** How many road names the short label shows. */
const LABEL_ROADS = 4;
/** A detour point this close to a fully closed stretch counts as "on" it. */
const CLOSED_NEAR_M = 15;
/** More than this much driving on a closed stretch is refused (crossing it at a junction is fine). */
const CLOSED_OVERLAP_MAX_M = 40;
/** Checks the detour every few metres. */
const SAMPLE_M = 5;

/**
 * The roads a driver follows, in order, from the name of the road under each click.
 * Clicks on the same road in a row count once, and roads with no name are left out.
 * One click between two clicks on road A (for example at a junction, where the road service
 * named the side street) still counts as road A, so "A → side street → A" stays "A".
 */
export function detourRoadNames(clickRoads: string[]): string[] {
  const names = clickRoads.map((n) => n.trim());
  const out: string[] = [];
  names.forEach((name, i) => {
    const before = names[i - 1];
    const smoothed = before && before === names[i + 1] ? before : name;
    if (smoothed && out[out.length - 1] !== smoothed) out.push(smoothed);
  });
  return out;
}

/** "via A → B → C → D +2 more", or "via local roads" when no road has a name. */
export function detourLabel(roads: string[]): string {
  if (!roads.length) return "via local roads";
  const extra = roads.length - LABEL_ROADS;
  return `via ${roads.slice(0, LABEL_ROADS).join(" → ")}${extra > 0 ? ` +${extra} more` : ""}`;
}

/** Where the detour starts and ends, with the words for the two dots on the map. */
export function detourEnds(route: DetourRoute) {
  const first = route.roads[0];
  const last = route.roads[route.roads.length - 1];
  return {
    start: route.path[0],
    end: route.path[route.path.length - 1],
    startLabel: first ? `Detour starts on ${first}` : "Detour starts here",
    endLabel: last ? `Detour ends on ${last}` : "Detour ends here",
  };
}

/** How far the detour gets from the pin, in metres. */
export function detourReach(pin: LatLng, path: LatLng[]): number {
  let far = 0;
  for (const p of path) far = Math.max(far, haversine(pin, p));
  return far;
}

/** While drawing: refuses a click too far from the pin. */
export function detourReachProblem(pin: LatLng, path: LatLng[]): string | null {
  const far = detourReach(pin, path);
  if (far <= DETOUR_REACH_M) return null;
  return `A detour must stay within ${formatDistance(DETOUR_REACH_M)} of the roadblock pin. That point is ${formatDistance(far)} away. Click closer to the pin.`;
}

/** While drawing: refuses a click that makes the whole detour too long. */
export function detourLengthProblem(totalM: number): string | null {
  if (totalM <= DETOUR_MAX_M) return null;
  return `A detour can be at most ${formatDistance(DETOUR_MAX_M)} long. Finish here, or draw a shorter way round.`;
}

/**
 * How many metres of the detour run on (within 15 m of) a fully closed stretch.
 * Partial stretches are left out: some lanes are still open there.
 */
export function closedOverlapM(path: LatLng[], segments: ClosedLine[] | undefined): number {
  const closed = (segments ?? []).filter((s) => s.kind === "full" && s.path.length >= 2);
  if (!closed.length) return 0;
  let overlap = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const length = haversine(a, b);
    const pieces = Math.max(1, Math.ceil(length / SAMPLE_M));
    for (let k = 0; k < pieces; k++) {
      // The middle of each small piece; a straight mix of the two ends is exact enough at this size.
      const t = (k + 0.5) / pieces;
      const mid = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
      if (closed.some((s) => distanceToPolyline(mid, s.path) <= CLOSED_NEAR_M)) overlap += length / pieces;
    }
  }
  return overlap;
}

/** True when the detour drives along a road this roadblock fully closes. */
export function usesClosedRoad(path: LatLng[], segments: ClosedLine[] | undefined): boolean {
  return closedOverlapM(path, segments) > CLOSED_OVERLAP_MAX_M;
}

/** Before saving: a reason the roadblock's detour can't be kept, or null when it is fine. */
export function detourProblem(rb: LatLng & { segments?: ClosedLine[]; detourRoute?: { path: LatLng[] } | null }): string | null {
  const route = rb.detourRoute;
  if (!route) return null;
  if (usesClosedRoad(route.path, rb.segments)) {
    return "The detour uses a road this roadblock fully closes. Redraw the detour, or make that stretch a partial block.";
  }
  if (detourReach(rb, route.path) > DETOUR_REACH_M) {
    return `The detour goes more than ${formatDistance(DETOUR_REACH_M)} from the pin. Move the pin back, or redraw the detour.`;
  }
  return null;
}

function sameRoute(a: DetourRoute, b: DetourRoute): boolean {
  return (
    a.lengthM === b.lengthM &&
    a.roads.join("|") === b.roads.join("|") &&
    a.path.length === b.path.length &&
    a.path.every((p, i) => p.lat === b.path[i].lat && p.lng === b.path[i].lng)
  );
}

/** The audit receipt line for a detour change, or null when the detour did not change. */
export function detourChange(before: DetourRoute | undefined, after: DetourRoute | undefined): string | null {
  if (!after) return before ? "Detour removed" : null;
  const text = `${detourLabel(after.roads)} (${formatDistance(after.lengthM)})`;
  if (!before) return `Detour drawn: ${text}`;
  return sameRoute(before, after) ? null : `Detour changed: ${text}`;
}

/** The public map draws a detour only while the roadblock is still in force. */
export function showsDetour(rb: Roadblock): boolean {
  return rb.status !== "completed" && (rb.detourRoute?.path.length ?? 0) >= 2;
}

/** Points to fit on screen when a roadblock with a detour opens: the pin, its closed stretches and the detour. */
export function detourFocusPoints(rb: Roadblock): LatLng[] {
  if (!rb.detourRoute?.path.length) return [];
  return [{ lat: rb.lat, lng: rb.lng }, ...(rb.segments ?? []).flatMap((s) => s.path), ...rb.detourRoute.path];
}
