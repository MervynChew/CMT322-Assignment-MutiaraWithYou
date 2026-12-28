"use server";

import { updateTag } from "next/cache";
import { stationEditorProblem } from "@/lib/auth/admin-access";
import { getAdminCheck } from "@/lib/data/admin";
import { STATIONS_TAG } from "@/lib/data/station-feed";
import { createClient } from "@/lib/supabase/server";
import { parseStationUpdate, type StationProblem } from "@/lib/validation/station";

export type StationResult = { ok: true } | StationProblem;

const NOT_SAVED: StationResult = { ok: false, message: "We couldn't save this station. Try again." };

/**
 * Saves the stage one station is in, or takes the update away (stage: null).
 * Only an admin who typed the 6-digit code in this session may do it. Next.js checks that each call
 * comes from our own site, but anyone can still call a Server Action without our form, so the person
 * and the input are checked again here. The database checks once more (Row Level Security, migration
 * create_stations).
 */
export async function updateStation(input: unknown): Promise<StationResult> {
  // 1. Who is asking? This asks Supabase Auth itself (getUser), so a login cookie copied before
  //    sign-out fails.
  const { viewer, access } = await getAdminCheck();
  const problem = stationEditorProblem(viewer, access);
  if (problem) return { ok: false, message: problem };

  // 2. Check the input on the server, even though the form checked it already.
  const parsed = parseStationUpdate(input);
  if (!parsed.ok) return parsed;
  const { code, stage } = parsed.data;

  // 3. Save. We never send the time or the person: the database fills them in.
  //    When a database rule refuses, Supabase gives no error, only no rows. So ask for the row back.
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("stations")
    .update({ stage })
    .eq("code", code)
    .select("code");
  if (error || data.length !== 1) {
    console.error(`[stations] save failed: code=${error?.code || "no row changed"}`);
    return NOT_SAVED;
  }

  // 4. Clear the cached list, so the dashboard and the home page show it now.
  updateTag(STATIONS_TAG);
  return { ok: true };
}
