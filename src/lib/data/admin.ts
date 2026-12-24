import "server-only";
import { cache } from "react";
import { adminAccess, type AdminAccess, type VerifiedTotp } from "@/lib/auth/admin-access";
import type { Viewer } from "@/lib/types";
import { getCheckedLogin } from "./viewer";

export type Admin = Exclude<Viewer, { role: "guest" }>;
export type AdminCheck = { viewer: Viewer; access: AdminAccess; totp: VerifiedTotp | null };

/**
 * Who is signed in, and how far they got with two-step sign-in (see src/lib/auth/admin-access.ts).
 * It asks Supabase Auth itself (getUser), so a login cookie copied before sign-out fails here.
 * <AdminOnly> and the /two-factor pages use it to choose what to show.
 */
export const getAdminCheck = cache(async (): Promise<AdminCheck> => {
  const { viewer, aal, totp } = await getCheckedLogin();
  return { viewer, access: adminAccess({ role: viewer.role, aal, hasTotp: totp !== null }), totp };
});

/**
 * Call this first in every function that reads admin data, and in every admin Server Action.
 * The admin layout and <AdminOnly> only decide what the screen shows; this protects the data.
 * It needs an admin who typed their 6-digit code in this session (aal2), not just a password.
 * Throws otherwise, so a forgotten `if` can never let data through.
 */
export async function requireAdmin(): Promise<Admin> {
  const { viewer, access } = await getAdminCheck();
  if (access !== "ok" || viewer.role !== "admin") throw new Error("Only admins who passed two-step sign-in can do this.");
  return viewer;
}
