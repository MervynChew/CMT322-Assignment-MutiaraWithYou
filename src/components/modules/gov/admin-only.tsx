import { redirect } from "next/navigation";
import { AdminRestricted } from "@/components/modules/gov/admin-shell";
import { getAdminCheck } from "@/lib/data/admin";

/**
 * Shows its children only to an admin who passed two-step sign-in, checked on the server with
 * Supabase Auth. An admin who signed in with only the password is sent to the 6-digit code step
 * (or to set up an authenticator app first). Guests and citizens get "Restricted area".
 * Wrap every admin page in it. The layout's check alone is not enough: Next.js renders each
 * page next to its layout, not inside it, so a page runs (and its output is sent to the
 * browser) even when the layout shows "Restricted area".
 * It reads cookies, so it must sit inside a <Suspense> boundary (the admin layout has one).
 */
export async function AdminOnly({ children }: { children: React.ReactNode }) {
  const { viewer, access } = await getAdminCheck();
  if (access === "setup-2fa") redirect("/two-factor/setup");
  if (access === "enter-code") redirect("/two-factor");
  if (access !== "ok") return <AdminRestricted citizen={viewer.role === "public"} />;
  return children;
}
