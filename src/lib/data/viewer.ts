import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { verifiedTotp, type VerifiedTotp } from "@/lib/auth/admin-access";
import { hasFreshStamp, IDLE_COOKIE } from "@/lib/auth/idle";
import { GUEST, toViewer } from "@/lib/auth/viewer";
import { hasAuthCookie } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import type { Viewer } from "@/lib/types";
import { FOLLOWED_AREAS_SELECT } from "@/lib/validation/area";
import { NOTIFICATION_SELECT } from "@/lib/validation/notifications";

/**
 * Two ways to check the login token:
 * - "token": getClaims() checks the token's signature on our server. Fast, no network call,
 *   but a token copied before sign-out still passes until it expires (about 1 hour).
 * - "session": getUser() also asks Supabase Auth itself, so a token from a signed-out session
 *   fails. It also lists the person's authenticator apps (for admin 2FA).
 */
type LoginCheck = "token" | "session";
type SupabaseServer = Awaited<ReturnType<typeof createClient>>;

/**
 * A checked login, with what the admin checks need (src/lib/data/admin.ts):
 * - aal: "aal2" once the person typed the 6-digit code in this session, otherwise "aal1".
 *   It comes from the signed token, so nobody can change it.
 * - totp: the person's finished authenticator app setup. Only the "session" check fills it.
 */
export type CheckedLogin = { viewer: Viewer; aal: string | null; totp: VerifiedTotp | null };
const NOBODY: CheckedLogin = { viewer: GUEST, aal: null, totp: null };

/** The checked login's user id, email, level and authenticator app, or null when the check fails. */
async function checkLogin(supabase: SupabaseServer, check: LoginCheck) {
  const { data: token, error } = await supabase.auth.getClaims();
  if (error || !token) return null;
  const { sub, email, aal } = token.claims;
  if (check === "token") return { sub, email, aal: aal ?? null, totp: null };

  const { data, error: userError } = await supabase.auth.getUser();
  if (userError || !data.user || data.user.id !== sub) return null;
  return { sub, email: data.user.email, aal: aal ?? null, totp: verifiedTotp(data.user.factors) };
}

async function loadLogin(check: LoginCheck): Promise<CheckedLogin> {
  const cookieStore = await cookies();
  // No login cookie: a guest. No need to ask Supabase (and no .env.local needed).
  if (!hasAuthCookie(cookieStore.getAll())) return NOBODY;

  // Signed in: the rest runs only for a real visit, never while Next.js prepares a page ahead of
  // time. Supabase reads the clock (Date.now) to check if the token expired, and a login check
  // must always use fresh data. This also throws if someone puts these inside "use cache".
  await connection();

  try {
    const supabase = await createClient();
    const login = await checkLogin(supabase, check);
    if (!login) return NOBODY;

    // 30 minutes without activity: treat the person as a guest here too. The proxy normally
    // ends the session first, but it skips some addresses (like /x.png), so we check again.
    if (!hasFreshStamp(cookieStore.get(IDLE_COOKIE)?.value, login.sub, Date.now())) return NOBODY;

    // Row Level Security lets each person read only their own row, and only the areas they follow.
    const { data: row } = await supabase
      .from("profiles")
      .select(`full_name, phone, role, created_at, ${NOTIFICATION_SELECT}, ${FOLLOWED_AREAS_SELECT}`)
      .eq("id", login.sub)
      .maybeSingle();
    const viewer = toViewer(login, row);
    return viewer.role === "guest" ? NOBODY : { viewer, aal: login.aal, totp: login.totp };
  } catch {
    return NOBODY; // Supabase is unreachable: show the page as a guest.
  }
}

/**
 * Who is signed in, for showing it on screen (navbar, profile). Uses the fast token check.
 * React's cache() makes it run at most once per request, however many components ask.
 * It reads cookies, so call it only inside a <Suspense> boundary or a Server Action.
 */
export const getViewer = cache(async () => (await loadLogin("token")).viewer);

/**
 * Who is signed in, asking Supabase Auth itself, with their 2FA level and authenticator app.
 * Every admin check uses it (through src/lib/data/admin.ts), so a login cookie copied before
 * sign-out stops working.
 */
export const getCheckedLogin = cache(() => loadLogin("session"));
