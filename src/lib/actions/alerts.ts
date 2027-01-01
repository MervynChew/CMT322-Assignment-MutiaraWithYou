"use server";

import { getCheckedLogin } from "@/lib/data/viewer";
import { createClient } from "@/lib/supabase/server";
import { alertReaderProblem, parseMarkRead } from "@/lib/validation/alerts";

export type MarkReadResult = { ok: true } | { ok: false; message: string };

const NOT_SAVED: MarkReadResult = { ok: false, message: "We couldn't mark that as read. Try again." };

/**
 * Marks one alert, or all of them, as read for the signed-in citizen.
 * Anyone can call a Server Action without our screen, so the person and the input are checked again
 * here. The database checks once more: only the person's own alerts, and only the "read" time.
 */
export async function markAlertsRead(input: unknown): Promise<MarkReadResult> {
  // 1. Who is asking? This asks Supabase Auth itself, so a login cookie copied before sign-out fails.
  const { viewer } = await getCheckedLogin();
  const problem = alertReaderProblem(viewer);
  if (problem) return { ok: false, message: problem };
  if (viewer.role === "guest") return NOT_SAVED; // already refused above; this only tells TypeScript so

  // 2. Which ones? One announcement or all, but only what the person has seen.
  const request = parseMarkRead(input);
  if (!request) return NOT_SAVED;

  // 3. Save. The id of the person comes from the checked login, never from the browser.
  const supabase = await createClient();
  const seen = supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", viewer.id)
    .is("read_at", null)
    .lte("created_at", request.upTo);
  const { error } = await (request.announcementId ? seen.eq("announcement_id", request.announcementId) : seen);
  if (error) {
    // The team sees the error code in the log; never who the person is.
    console.error(`[alerts] mark as read failed: code=${error.code || "none"}`);
    return NOT_SAVED;
  }
  return { ok: true };
}
