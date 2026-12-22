import { createHmac, timingSafeEqual } from "node:crypto";
import { authCookieOptions } from "@/lib/supabase/config";

/**
 * Log out after 30 minutes without activity (Supabase's own timeout needs a paid plan).
 *
 * After each request from a signed-in person, the server writes the time into the cookie
 * "mwy_last_active", plus a signature: an HMAC, a code made from that time, the user's id and
 * our secret key. Only our server knows the key, so nobody can make a valid signature for a
 * new time. src/lib/supabase/proxy.ts checks this cookie before every page and Server Action.
 */

export const IDLE_COOKIE = "mwy_last_active";
export const DEFAULT_IDLE_MINUTES = 30;
/** The proxy adds this to a Server Action request when it has just ended the session because of rest. */
export const SESSION_ENDED_HEADER = "x-mwy-session-ended";

type Env = Record<string, string | undefined>;

/** How long a person may rest. SESSION_IDLE_MINUTES (1 to 1440) can shorten it for a demo; otherwise 30 minutes. */
export function idleLimitMs(env: Env = process.env): number {
  const raw = env.SESSION_IDLE_MINUTES ?? "";
  const minutes = /^\d+$/.test(raw) ? Number(raw) : NaN;
  const ok = minutes >= 1 && minutes <= 1440;
  return (ok ? minutes : DEFAULT_IDLE_MINUTES) * 60_000;
}

/** The secret key from .env.local. Throws a clear error when it is missing or too short to be safe. */
export function idleSecret(env: Env = process.env): string {
  const secret = env.SESSION_IDLE_SECRET ?? "";
  if (secret.length < 32) {
    throw new Error("SESSION_IDLE_SECRET is missing or shorter than 32 characters. Add it to .env.local (see .env.example).");
  }
  return secret;
}

/** The signature for "this user was active at this time". The user's id is signed but not stored in the cookie. */
function sign(userId: string, time: string, secret: string) {
  return createHmac("sha256", secret).update(`${userId}.${time}`).digest("base64url");
}

/** The cookie value: "<time in ms>.<signature>". */
export function stampActivity(userId: string, now: number, secret: string): string {
  const time = String(now);
  return `${time}.${sign(userId, time, secret)}`;
}

/**
 * True only when the cookie was made by our server, for this user, less than `limitMs` ago.
 * A missing cookie, a changed time, another user's cookie or a wrong key all mean "signed out".
 */
export function isStillActive(stamp: string | undefined, userId: string, now: number, secret: string, limitMs: number): boolean {
  const match = /^(\d{1,16})\.([A-Za-z0-9_-]+)$/.exec(stamp ?? "");
  if (!match) return false;
  const [, time, signature] = match;

  const expected = Buffer.from(sign(userId, time, secret));
  const given = Buffer.from(signature);
  // timingSafeEqual takes the same time whether the first or the last letter is wrong,
  // so an attacker cannot guess the signature letter by letter by timing our answers.
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;

  return now - Number(time) < limitMs;
}

/**
 * The second check, for code that reads the signed-in person's data (src/lib/data/viewer.ts).
 * The proxy normally ends an idle session first, but it skips some addresses (for example
 * /x.png, see the matcher in src/proxy.ts), so the data code checks again. It reads the key
 * and the limit itself. No key on the server means "not active" (fail closed), never a crash.
 */
export function hasFreshStamp(stamp: string | undefined, userId: string, now: number, env: Env = process.env): boolean {
  let secret: string;
  try {
    secret = idleSecret(env);
  } catch {
    return false;
  }
  return isStillActive(stamp, userId, now, secret, idleLimitMs(env));
}

export type RequestKind = "page" | "action";

/**
 * - "action": a Server Action or other POST. We cannot send it to another page, because the browser is not navigating.
 * - "page": any GET: a page visit, a click on a link inside the app, or Next.js loading a link early
 *   in the background (a prefetch). Inside proxy.ts, Next.js removes its own router headers
 *   (rsc, next-router-prefetch, ...), so the proxy cannot tell a prefetch from a visit.
 *   That is fine: the router only prefetches after the person did something (a page load, a scroll,
 *   a hover, a click), never on a timer, so a browser left alone is still signed out after 30 minutes.
 */
export function requestKind(method: string): RequestKind {
  return method === "GET" || method === "HEAD" ? "page" : "action";
}

/** Same safety options as the login cookies (HttpOnly, SameSite=Lax), and the browser drops it after the limit. */
export function idleCookieOptions(limitMs: number, nodeEnv: string | undefined = process.env.NODE_ENV) {
  return { ...authCookieOptions(nodeEnv), maxAge: Math.floor(limitMs / 1000) };
}
