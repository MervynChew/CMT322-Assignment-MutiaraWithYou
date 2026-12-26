"use server";

import { adminToolProblem } from "@/lib/auth/admin-access";
import { getAdminCheck } from "@/lib/data/admin";
import { RoadSnapError, snapToRoad, traceAlongRoad } from "@/lib/road-service";
import type { RoadFailure, RoadPiece, RoadResult, SnappedPoint } from "@/lib/road-snap";
import { roadLegSchema, roadPointSchema } from "@/lib/validation/road";

/**
 * The admin's drawing tool asks these, for every click: "is this on a road, and which one?" and
 * "how does the road run from my last point to here?". Our server asks the road map service (OSRM),
 * so the browser never calls it directly. Each call checks, again, that an admin who passed
 * two-step sign-in is asking, and that the points are real Penang points.
 * Nothing here saves anything: the drawing is saved later with the roadblock.
 */

/** Only an admin who typed the 6-digit code may use the tool. */
async function adminOnly(): Promise<RoadFailure | null> {
  const { viewer, access } = await getAdminCheck();
  const problem = adminToolProblem(viewer, access);
  return problem ? { ok: false, code: "session", message: problem } : null;
}

/** Turns a road service problem into a message for the admin. Errors are returned, not thrown. */
function failed(e: unknown): RoadFailure {
  if (e instanceof RoadSnapError) return { ok: false, code: e.code, message: e.message };
  console.error("[road] unexpected failure while asking the road map service");
  return { ok: false, code: "network", message: "The road map service can't be reached right now. Wait a moment and click again." };
}

function badInput(issue: { message: string } | undefined): RoadFailure {
  return { ok: false, code: "input", message: issue?.message ?? "That point can't be used." };
}

/** Moves one clicked point onto the middle of the road under it, or says why it can't be used. */
export async function snapRoadPoint(input: unknown): Promise<RoadResult<SnappedPoint>> {
  const refused = await adminOnly();
  if (refused) return refused;
  const parsed = roadPointSchema.safeParse(input);
  if (!parsed.success) return badInput(parsed.error.issues[0]);
  try {
    return { ok: true, value: await snapToRoad(parsed.data) };
  } catch (e) {
    return failed(e);
  }
}

/** The road from the last point to the new click, as it really runs. Refused if the road doesn't go there directly. */
export async function traceRoadPiece(input: unknown): Promise<RoadResult<RoadPiece>> {
  const refused = await adminOnly();
  if (refused) return refused;
  const parsed = roadLegSchema.safeParse(input);
  if (!parsed.success) return badInput(parsed.error.issues[0]);
  try {
    const { from, to, alternatives } = parsed.data;
    return { ok: true, value: await traceAlongRoad(from, to, alternatives) };
  } catch (e) {
    return failed(e);
  }
}
