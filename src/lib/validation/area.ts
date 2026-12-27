import { z } from "zod";
import { isAreaId } from "@/lib/areas";
import type { Viewer } from "@/lib/types";

/** Rules for following an area, used by the Server Action in src/lib/actions/areas.ts. */

/**
 * One switch change from the browser: which area, and follow or stop. Extra fields are dropped,
 * so a user id sent from the browser never gets through.
 */
export const areaFollowSchema = z.object({
  areaId: z.string().refine(isAreaId, "Pick an area from the list."),
  follow: z.boolean(),
});

export const ADMINS_DO_NOT_FOLLOW = "Only citizens can follow areas.";

/** Why this person may not follow areas, or null when they may. Admins write the alerts, so they do not follow. */
export function areaFollowProblem(viewer: Viewer): string | null {
  if (viewer.role === "guest") return "Your session has ended. Sign in again to choose your areas.";
  if (viewer.role === "admin") return ADMINS_DO_NOT_FOLLOW;
  return null;
}

/**
 * Add this to a Supabase `select(...)` on `profiles`: Supabase follows the link between the two
 * tables and sends the person's followed areas along with their profile, in the same request.
 */
export const FOLLOWED_AREAS_SELECT = "area_subscriptions(area_id)";

// A missing or odd list becomes empty instead of failing, because the areas must never sign someone out.
const followedRowSchema = z.object({
  area_subscriptions: z.array(z.object({ area_id: z.string() })).catch([]),
});

/** The area ids from a profiles row read with FOLLOWED_AREAS_SELECT. Areas we do not know are left out. */
export function followedAreasFromRow(row: unknown): string[] {
  const parsed = followedRowSchema.safeParse(row);
  return parsed.success ? parsed.data.area_subscriptions.map((s) => s.area_id).filter(isAreaId) : [];
}
