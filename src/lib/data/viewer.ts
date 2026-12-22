import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { GUEST, toViewer } from "@/lib/auth/viewer";
import { hasAuthCookie } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import type { Viewer } from "@/lib/types";

/**
 * Who is signed in on this request, checked on the server.
 * React's cache() makes it run at most once per request, however many components ask.
 * It reads cookies, so call it only inside a <Suspense> boundary or a Server Action.
 */
export const getViewer = cache(async (): Promise<Viewer> => {
  const cookieStore = await cookies();
  // No login cookie: a guest. No need to ask Supabase (and no .env.local needed).
  if (!hasAuthCookie(cookieStore.getAll())) return GUEST;

  // Signed in: the rest runs only for a real visit, never while Next.js prepares a page ahead of
  // time. Supabase reads the clock (Date.now) to check if the token expired, and a login check
  // must always use fresh data. This also throws if someone puts getViewer inside "use cache".
  await connection();

  try {
    const supabase = await createClient();
    // getClaims() checks the token's signature, so a forged cookie fails here.
    const { data, error } = await supabase.auth.getClaims();
    if (error || !data) return GUEST;

    // Row Level Security lets each person read only their own row.
    const { data: row } = await supabase
      .from("profiles")
      .select("full_name, phone, role")
      .eq("id", data.claims.sub)
      .maybeSingle();
    return toViewer(data.claims, row);
  } catch {
    return GUEST; // Supabase is unreachable: show the page as a guest.
  }
});
