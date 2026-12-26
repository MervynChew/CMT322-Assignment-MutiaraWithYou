import "server-only";
import { haversine } from "./geo";
import {
  followsDirectly,
  roadClickProblem,
  SHORT_LINK_M,
  staysOnClickedRoads,
  type RoadErrorCode,
  type RoadPiece,
  type SnappedPoint,
} from "./road-snap";
import type { LatLng } from "./types";

/**
 * Road help for the admin drawing tool, using the public OSRM servers (the OpenStreetMap road
 * network). It runs on our server only (CLAUDE.md: call map services from our server), so the
 * browser never talks to OSRM. It answers two questions:
 *  1. Which road is under this click? (A click on a building or open land is refused.)
 *  2. How does that road run from the last click to this one? (So the line stays on the road.)
 * It never chooses another way round: if the road does not go directly between the two clicks,
 * or would use a street the admin did not click, the admin is asked to click the turn in between.
 */
/** Two public OSRM servers with the same API: the second is used when the first is busy or down. */
const OSRM_SERVERS = ["https://router.project-osrm.org", "https://routing.openstreetmap.de/routed-car"];

/** Other road spots near a click, tried when joining it to the last point (e.g. the other side of a divided road). */
const ALTERNATIVE_SNAP_M = 45;

export class RoadSnapError extends Error {
  constructor(
    public code: Exclude<RoadErrorCode, "session" | "input">,
    message: string,
  ) {
    super(message);
  }
}

type OsrmWaypoint = { location: [number, number]; name: string; distance: number };
type OsrmRoute = {
  distance: number;
  geometry: { coordinates: [number, number][] };
  legs: { steps: { name: string; distance: number }[] }[];
};

/** Calls the first OSRM server that answers; a busy, failing or slow server falls through to the next. */
async function osrm<T>(path: string): Promise<T> {
  let lastStatus: number | null = null;
  for (const server of OSRM_SERVERS) {
    try {
      const res = await fetch(`${server}${path}`, { signal: AbortSignal.timeout(7000), cache: "no-store" });
      if (res.ok) return (await res.json()) as T;
      lastStatus = res.status;
    } catch {
      // Unreachable or timed out: try the next server.
    }
  }
  throw new RoadSnapError(
    "network",
    lastStatus
      ? `The road map service is busy (${lastStatus}). Wait a moment and click again.`
      : "The road map service can't be reached right now. Wait a moment and click again.",
  );
}

/** OSRM wants "longitude,latitude". */
const at = (p: LatLng) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`;

/** Moves a click onto the middle of the road under it, or refuses it if it isn't on a road. */
export async function snapToRoad(p: LatLng): Promise<SnappedPoint> {
  const data = await osrm<{ code: string; waypoints?: OsrmWaypoint[] }>(`/nearest/v1/driving/${at(p)}?number=4`);
  const [w, ...others] = data.waypoints ?? [];
  const problem = roadClickProblem(w ? w.distance : null);
  if (problem || !w) throw new RoadSnapError("off-road", problem ?? "That point isn't on a road.");
  const point = { lat: w.location[1], lng: w.location[0] };
  const alternatives = others
    .filter((o) => o.distance <= ALTERNATIVE_SNAP_M)
    .map((o) => ({ lat: o.location[1], lng: o.location[0] }))
    .filter((o) => haversine(o, point) > 3);
  return { point, road: w.name.trim(), offsetM: w.distance, alternatives };
}

async function route(from: LatLng, to: LatLng): Promise<OsrmRoute | null> {
  const data = await osrm<{ code: string; routes?: OsrmRoute[] }>(
    `/route/v1/driving/${at(from)};${at(to)}?overview=full&geometries=geojson&steps=true`,
  );
  return data.routes?.[0] ?? null;
}

/** The shorter of a→b and b→a: the road's shape is the same both ways, but a one-way street only allows one. */
async function shorterWay(a: LatLng, b: LatLng) {
  const [forward, backward] = await Promise.all([route(a, b), route(b, a)]);
  if (forward && (!backward || forward.distance <= backward.distance)) return { route: forward, reversed: false };
  if (backward) return { route: backward, reversed: true };
  return null;
}

/**
 * The road from the last click `a` to the new click `b`, as the road really runs (with its bends).
 * On a divided road a click can land on the other side, which is only reached by a long U-turn;
 * the other road spots near the click are then tried too. A piece is used only if it goes directly
 * (not much longer than a straight line) and stays on the road under each of the two clicks.
 * Otherwise it is refused, so the admin clicks the turn in between and decides the way.
 * There is no straight-line fallback: the line is always the road itself.
 */
export async function traceAlongRoad(a: LatLng, b: LatLng, alternatives: LatLng[] = []): Promise<RoadPiece> {
  for (const end of [b, ...alternatives]) {
    const way = await shorterWay(a, end);
    if (!way) continue;
    const steps = way.route.legs.flatMap((l) => l.steps);
    if (followsDirectly(haversine(a, end), way.route.distance) && staysOnClickedRoads(steps)) {
      const path = way.route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
      if (way.reversed) path.reverse();
      const roads = steps.filter((s) => s.distance > SHORT_LINK_M && s.name.trim()).map((s) => s.name.trim());
      if (way.reversed) roads.reverse();
      return { path, lengthM: way.route.distance, roads, end };
    }
  }

  throw new RoadSnapError(
    "not-direct",
    "The road doesn't go directly from your last point to this one. Click the corner, turn or side street in between first, so the line follows the road you mean.",
  );
}
