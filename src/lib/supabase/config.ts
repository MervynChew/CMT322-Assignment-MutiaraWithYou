import { z } from "zod";

/**
 * Settings for talking to Supabase. Only our server reads them, so the names
 * have no NEXT_PUBLIC_ prefix and are never sent to the browser.
 */
const envSchema = z.object({
  SUPABASE_URL: z.url({ protocol: /^https?$/ }),
  SUPABASE_PUBLISHABLE_KEY: z
    .string()
    .min(1)
    // A secret key skips Row Level Security, so it must never be used here.
    .refine((key) => !key.startsWith("sb_secret_"), "This is a secret key. Use the publishable key."),
});

type Env = Record<string, string | undefined>;

/** Reads and checks the Supabase settings. Throws a clear error naming any setting that is missing or wrong. */
export function readSupabaseEnv(env: Env = process.env) {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => String(issue.path[0])))].join(", ");
    throw new Error(`Supabase settings missing or wrong: ${names}. Add them to .env.local (see .env.example).`);
  }
  return { url: result.data.SUPABASE_URL, publishableKey: result.data.SUPABASE_PUBLISHABLE_KEY };
}

/** How long we wait for Supabase before giving up, so a slow Supabase cannot freeze our pages. */
export const SUPABASE_TIMEOUT_MS = 8000;

/** Wraps fetch so every call to Supabase stops after `ms` milliseconds. */
export function withTimeout(fetchImpl: typeof fetch, ms = SUPABASE_TIMEOUT_MS): typeof fetch {
  const timed = (input: RequestInfo | URL, init?: RequestInit) => {
    const timeout = AbortSignal.timeout(ms);
    // Keep any stop signal the caller already passed, and add ours.
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetchImpl(input, { ...init, signal });
  };
  return timed as typeof fetch;
}

/**
 * True when the request carries Supabase's login cookie: "sb-<project>-auth-token",
 * or its parts ".0", ".1"… when it is too big for one cookie. Guests have none.
 */
export function hasAuthCookie(cookies: { name: string }[]) {
  return cookies.some((cookie) => /^sb-.+-auth-token(\.\d+)?$/.test(cookie.name));
}

/**
 * Options for the login cookies. The package default is httpOnly: false, so we set it.
 * - httpOnly: browser JavaScript cannot read the cookie, so an XSS bug cannot steal it.
 * - secure: the cookie only travels over HTTPS. Off in development, because http://localhost has no HTTPS.
 * - sameSite "lax": other websites cannot send the cookie with their forms (stops most CSRF).
 */
export function authCookieOptions(nodeEnv: string | undefined = process.env.NODE_ENV) {
  return {
    httpOnly: true,
    secure: nodeEnv !== "development",
    sameSite: "lax",
    path: "/",
  } as const;
}

/**
 * Options that delete a cookie. Max-Age=0 alone is not enough from the proxy: on a Server Action
 * request, Next.js copies the proxy's cookies into the action's response and drops "Max-Age=0"
 * (0 counts as "false"), so the browser would keep an empty cookie. A date in 1970 survives that copy.
 */
export function expiredCookieOptions(nodeEnv: string | undefined = process.env.NODE_ENV) {
  return { ...authCookieOptions(nodeEnv), maxAge: 0, expires: new Date(0) };
}
