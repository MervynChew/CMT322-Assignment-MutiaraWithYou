"use server";

import { getCheckedLogin } from "@/lib/data/viewer";
import { createClient } from "@/lib/supabase/server";
import { areaFollowProblem, areaFollowSchema } from "@/lib/validation/area";

/** On success: whether the person now follows the area. */
export type AreaFollowResult = { ok: true; followed: boolean } | { ok: false; error: string };

const NOT_SAVED: AreaFollowResult = { ok: false, error: "We couldn't save that area. Try again." };
const REMOVE_FAILED: RemoveAreasResult = { ok: false, error: "We couldn't remove your areas. Try again." };

/** Postgres's code for "this row is already there". */
const ALREADY_THERE = "23505";

/**
 * Follow an area, or stop following it, for the signed-in citizen.
 * Next.js checks that each call comes from our own site, but anyone can still call a Server Action
 * without our screen, so the person and the input are checked again here. The database checks once
 * more (Row Level Security, migration create_areas).
 * Nothing is sent yet (FR-15): this only saves the choice.
 */
export async function setAreaFollowed(input: unknown): Promise<AreaFollowResult> {
  // 1. Who is asking? This asks Supabase Auth itself (getUser), so a login cookie copied before
  //    sign-out fails. Only citizens may follow areas.
  const { viewer } = await getCheckedLogin();
  const problem = areaFollowProblem(viewer);
  if (problem) return { ok: false, error: problem };
  // areaFollowProblem has already refused guests; this line only tells TypeScript so.
  if (viewer.role === "guest") return NOT_SAVED;

  // 2. Only an area from our list, and only on or off.
  const parsed = areaFollowSchema.safeParse(input);
  if (!parsed.success) return NOT_SAVED;
  const { areaId, follow } = parsed.data;

  // 3. Following adds a row; stopping removes it. When adding we send only the area: the database
  //    fills in the person from the login token, so nobody can follow an area for someone else.
  const supabase = await createClient();
  const { error } = follow
    ? await supabase.from("area_subscriptions").insert({ area_id: areaId })
    : await supabase.from("area_subscriptions").delete().eq("user_id", viewer.id).eq("area_id", areaId);
  // Already followed (for example, tapped in another tab): that is what the person wanted.
  if (error && !(follow && error.code === ALREADY_THERE)) {
    // The team sees the error code in the log; never who the person is or which area.
    console.error(`[areas] save failed: code=${error.code || "none"}`);
    return NOT_SAVED;
  }
  return { ok: true, followed: follow };
}

export type RemoveAreasResult = { ok: true } | { ok: false; error: string };

/**
 * Deletes every area the signed-in citizen follows. Turning Smart location alerts off only pauses
 * the alerts and keeps the areas, so this is how a person removes that information completely.
 */
export async function removeAllAreas(): Promise<RemoveAreasResult> {
  const { viewer } = await getCheckedLogin();
  const problem = areaFollowProblem(viewer);
  if (problem) return { ok: false, error: problem };
  if (viewer.role === "guest") return REMOVE_FAILED; // already refused above; this only tells TypeScript so

  // The id comes from the checked login, never from the browser. Row Level Security also limits
  // this to the person's own rows.
  const supabase = await createClient();
  const { error } = await supabase.from("area_subscriptions").delete().eq("user_id", viewer.id);
  if (error) {
    console.error(`[areas] remove all failed: code=${error.code || "none"}`);
    return REMOVE_FAILED;
  }
  return { ok: true };
}
