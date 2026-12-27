import { formatDistance, haversine } from "./geo";
import type { LatLng } from "./types";

/**
 * The blocked zone is the circle around a roadblock's pin. It always covers everything the admin drew:
 * the closed roads and the detour. The Post tab uses these rules while the admin draws, moves the pin
 * or changes the radius, and the server uses them again for every post.
 */

/** The size of the circle, in metres. The database has the same limits (migration create_roadblocks). */
export const RADIUS_MIN = 50;
export const RADIUS_MAX = 1000;
/** The radius goes up in steps of this many metres. */
const STEP_M = 10;
/** Saving a place rounds it a tiny bit, so a line exactly on the edge must not be refused. */
const ROUNDING_M = 1;

/** The parts of a roadblock these rules look at: its pin and its drawn lines. */
type Zoned = LatLng & { segments?: { path: LatLng[] }[]; detourRoute?: { path: LatLng[] } | null };

/** The farthest point of a line from the pin. That is always one of its corners, so we check only those. */
function reach(pin: LatLng, path: LatLng[]): number {
  return path.reduce((far, p) => Math.max(far, haversine(pin, p)), 0);
}

const closedReach = (rb: Zoned) => Math.max(0, ...(rb.segments ?? []).map((s) => reach(rb, s.path)));
const detourReach = (rb: Zoned) => reach(rb, rb.detourRoute?.path ?? []);

/** How far the drawn lines go from the pin, in metres. `drawing` is a line that is not finished yet. */
export function drawnReach(rb: Zoned, drawing: LatLng[] = []): number {
  return Math.max(closedReach(rb), detourReach(rb), reach(rb, drawing));
}

/** The smallest circle that still covers every drawn line. The radius slider stops here. */
export function smallestRadius(rb: Zoned, drawing?: LatLng[]): number {
  const needed = Math.ceil(drawnReach(rb, drawing) / STEP_M) * STEP_M;
  return Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, needed));
}

/** Makes the circle bigger when it does not cover every drawn line. Never makes it smaller. */
export function fitRadius<T extends Zoned & { radiusM: number }>(rb: T, drawing?: LatLng[]): T {
  const smallest = smallestRadius(rb, drawing);
  return smallest > rb.radiusM ? { ...rb, radiusM: smallest } : rb;
}

/** Why the circle does not cover the drawn lines, or null when it does. */
export function zoneProblem(rb: Zoned & { radiusM: number }): string | null {
  const far = drawnReach(rb);
  if (far <= rb.radiusM + ROUNDING_M) return null;
  const goes = `${detourReach(rb) === far ? "The detour" : "A closed road"} goes ${formatDistance(far)} from the pin`;
  return far > RADIUS_MAX
    ? `${goes}, but the blocked zone can be at most ${formatDistance(RADIUS_MAX)}. Draw it closer to the pin, or move the pin.`
    : `${goes}, outside the blocked zone (${formatDistance(rb.radiusM)}). Make the radius bigger, or draw it closer to the pin.`;
}
