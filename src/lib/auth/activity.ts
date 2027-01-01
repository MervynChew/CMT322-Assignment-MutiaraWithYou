/**
 * Shared by the browser (activity-ping.tsx) and the proxy. Nothing secret here, so the browser may load it.
 *
 * Why the browser must help: Next.js loads the pages behind links early (a prefetch), so a click on a
 * link often shows the page with no request to our server at all. Typing in a long form sends nothing
 * either. So when a signed-in person clicks, taps, types or scrolls with the mouse wheel, the browser
 * sends one small request, and the proxy restarts the 30 minutes (or ends the session if it is too late).
 */

/** At most one "still here" request every 15 seconds, however much the person clicks. */
export const ACTIVITY_PING_MS = 15_000;

/** True when enough time has passed since the last "still here" request. */
export function shouldPing(now: number, lastPing: number | null): boolean {
  return lastPing === null || now - lastPing >= ACTIVITY_PING_MS;
}

/** /sign-in?reason=idle&next=<the page they were on>, so they come back to it after signing in. */
export function idleSignInPath(pathname: string, search = ""): string {
  const params = new URLSearchParams({ reason: "idle" });
  if (pathname !== "/sign-in" && pathname !== "/sign-up") params.set("next", pathname + search);
  return `/sign-in?${params}`;
}
