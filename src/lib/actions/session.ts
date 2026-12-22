"use server";

import { headers } from "next/headers";
import { SESSION_ENDED_HEADER } from "@/lib/auth/idle";

/**
 * The browser calls this when a signed-in person clicks, taps, types or scrolls (see activity-ping.tsx).
 * The real work happens before this runs: src/lib/supabase/proxy.ts sees the request and either
 * restarts the 30 minutes or, if the person rested too long, ends the session.
 * This only tells the browser which one happened. It reads no data and changes nothing.
 */
export async function stillHere(): Promise<{ signedOut: boolean }> {
  return { signedOut: (await headers()).get(SESSION_ENDED_HEADER) === "idle" };
}
