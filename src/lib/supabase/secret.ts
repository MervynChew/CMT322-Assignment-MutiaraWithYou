import "server-only";
import { createClient } from "@supabase/supabase-js";
import { readSupabaseEnv, withTimeout } from "./config";

/**
 * A Supabase client with the secret key. That key skips every database rule (Row Level Security), so:
 * - only src/lib/email/send.ts may use it, to call the functions of the two email waiting lists;
 * - never use it to answer a visitor. For that, use createClient() from ./server.ts, which has only
 *   the rights of the signed-in person.
 * "server-only" makes the build fail if this file ever gets into code for the browser.
 */
export function createSecretClient(secretKey: string) {
  return createClient(readSupabaseEnv().url, secretKey, {
    global: { fetch: withTimeout(fetch) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
