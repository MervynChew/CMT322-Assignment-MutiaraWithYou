import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { hasFreshStamp, IDLE_COOKIE } from "@/lib/auth/idle";
import { GUEST, toViewer } from "@/lib/auth/viewer";
import { hasAuthCookie } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import type { Viewer } from "@/lib/types";

/**
 * Two ways to check the login token:
 * - "token": getClaims() checks the token's signature on our server. Fast, no network call,
 *   but a token copied before sign-out still passes until it expires (about 1 hour).
 * - "session": getUser() asks Supabase Auth itself, so a token from a signed-out session fails.
 */
type LoginCheck = "token" | "session";
type SupabaseServer = Awaited<ReturnType<typeof createClient>>;

/** The checked login's user id and email, or null when the check fails. */
async function checkLogin(supabase: SupabaseServer, check: LoginCheck) {
  if (check === "token") {
    const { data, error } = await supabase.auth.getClaims();
    return error || !data ? null : { sub: data.claims.sub, email: data.claims.email };
  }
  const { data, error } = await supabase.auth.getUser();
  return error || !data.user ? null : { sub: data.user.id, email: data.user.email };
}

async function loadViewer(check: LoginCheck): Promise<Viewer> {
  const cookieStore = await cookies();
  // No login cookie: a guest. No need to ask Supabase (and no .env.local needed).
  if (!hasAuthCookie(cookieStore.getAll())) return GUEST;

  // Signed in: the rest runs only for a real visit, never while Next.js prepares a page ahead of
  // time. Supabase reads the clock (Date.now) to check if the token expired, and a login check
  // must always use fresh data. This also throws if someone puts these inside "use cache".
  await connection();

  try {
    const supabase = await createClient();
    const login = await checkLogin(supabase, check);
    if (!login) return GUEST;

    // 30 minutes without activity: treat the person as a guest here too. The proxy normally
    // ends the session first, but it skips some addresses (like /x.png), so we check again.
    if (!hasFreshStamp(cookieStore.get(IDLE_COOKIE)?.value, login.sub, Date.now())) return GUEST;

    // Row Level Security lets each person read only their own row.
    const { data: row } = await supabase
      .from("profiles")
      .select("full_name, phone, role")
      .eq("id", login.sub)
      .maybeSingle();
    return toViewer(login, row);
  } catch {
    return GUEST; // Supabase is unreachable: show the page as a guest.
  }
}

/**
 * Who is signed in, for showing it on screen (navbar, profile). Uses the fast token check.
 * React's cache() makes it run at most once per request, however many components ask.
 * It reads cookies, so call it only inside a <Suspense> boundary or a Server Action.
 */
export const getViewer = cache(() => loadViewer("token"));

/**
 * Who is signed in, asking Supabase Auth itself. Use it for every admin check
 * (see <AdminOnly> and requireAdmin), so a login cookie copied before sign-out stops working.
 */
export const getCheckedViewer = cache(() => loadViewer("session"));
