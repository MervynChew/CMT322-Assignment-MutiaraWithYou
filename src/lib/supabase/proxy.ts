import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authCookieOptions, hasAuthCookie, readSupabaseEnv, withTimeout } from "./config";

/**
 * Runs before each page (called from src/proxy.ts). It checks the login token and,
 * when the token is close to expiring, swaps it for a new one. The new cookies go to
 * the request (so this page sees them) and to the response (so the browser keeps them).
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
  try {
    await supabase.auth.getClaims();
  } catch {
    // Supabase is unreachable. Let the page load; pages and actions check the user again themselves.
  }

  // Return the response that setAll built. An older one would lose the new cookies and sign the user out.
  return response;
}
