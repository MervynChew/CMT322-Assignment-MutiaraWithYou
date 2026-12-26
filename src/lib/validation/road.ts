import { z } from "zod";

/**
 * Checks for the points the admin's drawing tool sends to our server (src/lib/actions/road.ts).
 * Our server then asks the road map service about them, so only real Penang points get through.
 * Zod drops any extra field, so nothing else from the browser reaches the road service.
 */

const OUTSIDE = "That point is outside Penang.";

/** A box around Penang Island and Seberang Perai, with some room at the edges. */
export const PENANG_BOX = { south: 5.0, north: 5.7, west: 100.0, east: 100.7 } as const;

/** The road service gives at most this many other road spots near a click (see snapToRoad). */
export const MAX_ALTERNATIVES = 4;

/** One point on the map. Zod 4 numbers already refuse NaN and Infinity. */
export const roadPointSchema = z.object({
  lat: z.number().min(PENANG_BOX.south, OUTSIDE).max(PENANG_BOX.north, OUTSIDE),
  lng: z.number().min(PENANG_BOX.west, OUTSIDE).max(PENANG_BOX.east, OUTSIDE),
});

/** The last point and the new click, plus other road spots near the click (for example the other side of a divided road). */
export const roadLegSchema = z.object({
  from: roadPointSchema,
  to: roadPointSchema,
  alternatives: z.array(roadPointSchema).max(MAX_ALTERNATIVES).default([]),
});
