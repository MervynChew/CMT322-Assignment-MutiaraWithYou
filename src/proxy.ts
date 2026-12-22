import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

/**
 * Runs on the server before every page and Server Action (Next.js 16 renamed middleware.ts to proxy.ts).
 * It only keeps the login session fresh. It is NOT the security check: every page and
 * Server Action checks the user itself, because a proxy can be skipped by a matcher change.
 */
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Skip files that never need a login: build files, the image optimiser, the icon, pictures and PDFs.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|pdf)$).*)"],
};
