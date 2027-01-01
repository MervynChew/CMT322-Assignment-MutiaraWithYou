import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { idleSignInPath } from "@/lib/auth/activity";
import {
  IDLE_COOKIE,
  SESSION_ENDED_HEADER,
  idleCookieOptions,
  idleLimitMs,
  idleSecret,
  isStillActive,
  requestKind,
  stampActivity,
} from "@/lib/auth/idle";
import { authCookieOptions, expiredCookieOptions, hasAuthCookie, readSupabaseEnv, withTimeout } from "./config";

type SupabaseProxyClient = ReturnType<typeof createServerClient>;

/**
 * Runs before each page and Server Action (called from src/proxy.ts). It does two jobs:
 * 1. It checks the login token and, when the token is close to expiring, swaps it for a new one.
 *    The new cookies go to the request (so this page sees them) and to the response (so the browser keeps them).
 * 2. It signs the person out after 30 minutes without activity (see src/lib/auth/idle.ts).
 */
export async function updateSession(request: NextRequest) {
  // Guests have no login cookie, so there is nothing to refresh. This also keeps
  // the public pages working on a computer that has no .env.local yet.
  if (!hasAuthCookie(request.cookies.getAll())) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const { url, publishableKey } = readSupabaseEnv();

  const supabase = createServerClient(url, publishableKey, {
    global: { fetch: withTimeout(fetch) },
    cookieOptions: authCookieOptions(),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        // No-cache headers, so a shared cache never keeps a response that carries someone's login cookie.
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });

  // Nothing may run between creating the client and getClaims(): this call is what refreshes the session.
  let userId: string | undefined;
  try {
    const { data } = await supabase.auth.getClaims();
    userId = data?.claims.sub;
  } catch {
    // Supabase is unreachable. Let the page load; pages and actions check the user again themselves.
  }

  // No working login, so there is no session to time.
  if (!userId) return response;

  // Return the response that setAll built. An older one would lose the new cookies and sign the user out.
  return checkActivity(request, response, supabase, userId);
}

/** Keeps the session if the person was active in the last 30 minutes; otherwise ends it. */
async function checkActivity(request: NextRequest, response: NextResponse, supabase: SupabaseProxyClient, userId: string) {
  const kind = requestKind(request.method);
  const limitMs = idleLimitMs();
  const now = Date.now();

  let secret: string | null = null;
  try {
    secret = idleSecret();
  } catch (error) {
    // No secret on this server: we cannot check the stamp, so we sign the person out (fail closed).
    console.error(error instanceof Error ? error.message : String(error));
  }

  if (secret && isStillActive(request.cookies.get(IDLE_COOKIE)?.value, userId, now, secret, limitMs)) {
    // Active: this request starts the 30 minutes again.
    response.cookies.set(IDLE_COOKIE, stampActivity(userId, now, secret), idleCookieOptions(limitMs));
    return response;
  }

  // Idle for too long (or no valid stamp). Every "sb-" cookie belongs to the Supabase login.
  // A background prefetch ends the session too: Next.js keeps its redirect, so the person's
  // next click on that link still lands on sign-in with the message.
  const loginCookies = request.cookies.getAll().map((cookie) => cookie.name).filter((name) => name.startsWith("sb-"));

  // End the session in Supabase too, so a copy of the cookies cannot be used later.
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // Supabase is unreachable. We still delete the cookies below.
  }

  // The rest of this request (the page or the action) runs as a guest.
  for (const name of [...loginCookies, IDLE_COOKIE]) request.cookies.delete(name);
  // A page visit goes to sign-in with a message. A Server Action cannot be sent to another page,
  // so it runs as a guest and must refuse anything that needs a login (every action checks the user).
  // The header tells the "still here" action (src/lib/actions/session.ts) to send the browser to sign-in.
  if (kind === "action") request.headers.set(SESSION_ENDED_HEADER, "idle");
  const ended =
    kind === "page"
      ? NextResponse.redirect(new URL(idleSignInPath(request.nextUrl.pathname, request.nextUrl.search), request.url))
      : NextResponse.next({ request });
  for (const name of [...loginCookies, IDLE_COOKIE]) ended.cookies.set(name, "", expiredCookieOptions());
  ended.headers.set("Cache-Control", "private, no-store");
  return ended;
}
