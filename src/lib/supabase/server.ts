import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { authCookieOptions, readSupabaseEnv, SUPABASE_TIMEOUT_MS, withTimeout } from "./config";

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 * Make a new one for every request, because it carries this request's login cookies.
 * With cacheComponents on, call it only inside a <Suspense> boundary or a Server Action.
 * Each call to Supabase stops after `timeoutMs` (8 seconds). Uploads pass a longer time.
 */
export async function createClient({ timeoutMs = SUPABASE_TIMEOUT_MS }: { timeoutMs?: number } = {}) {
  const cookieStore = await cookies();
  const { url, publishableKey } = readSupabaseEnv();

  return createServerClient(url, publishableKey, {
    global: { fetch: withTimeout(fetch, timeoutMs) },
    cookieOptions: authCookieOptions(),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Server Components cannot write cookies. That is fine: src/proxy.ts refreshes the session.
        }
      },
    },
  });
}
