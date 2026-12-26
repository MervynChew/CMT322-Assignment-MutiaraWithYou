import "server-only";
import { createClient } from "@supabase/supabase-js";
import { readSupabaseEnv, withTimeout } from "./config";

/**
 * A Supabase client that never signs in and reads no cookies. It sees only what a guest may see
 * (the database rules decide that), so its results are the same for everyone and may be kept in
 * the shared Next.js cache ("use cache" cannot read cookies anyway).
 * Use it only for public data, such as announcements. For anything about the signed-in person,
 * use createClient() from ./server.ts.
 */
export function createPublicClient() {
  const { url, publishableKey } = readSupabaseEnv();
  return createClient(url, publishableKey, {
    global: { fetch: withTimeout(fetch) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
