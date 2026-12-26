import "server-only";
import { createClient } from "@supabase/supabase-js";
import { readSupabaseEnv, withTimeout } from "./config";

/**
 * A Supabase client that keeps nothing: no cookies, no saved session, no token refresh.
 * It is only for checking a password (src/lib/auth/current-password.ts), whose extra sign-in must
 * never replace the person's own login. Make a new one for every check, and never use it for data.
 */
export function createPasswordCheckClient() {
  const { url, publishableKey } = readSupabaseEnv();
  return createClient(url, publishableKey, {
    global: { fetch: withTimeout(fetch) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
