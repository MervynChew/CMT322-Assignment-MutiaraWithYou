import { AdminRestricted } from "@/components/modules/gov/admin-shell";
import { getCheckedViewer } from "@/lib/data/viewer";

/**
 * Shows its children only to an admin, checked on the server with Supabase Auth.
 * Wrap every admin page in it. The layout's check alone is not enough: Next.js renders each
 * page next to its layout, not inside it, so a page runs (and its output is sent to the
 * browser) even when the layout shows "Restricted area".
 * It reads cookies, so it must sit inside a <Suspense> boundary (the admin layout has one).
 */
export async function AdminOnly({ children }: { children: React.ReactNode }) {
  const viewer = await getCheckedViewer();
  if (viewer.role !== "admin") return <AdminRestricted citizen={viewer.role === "public"} />;
  return children;
}
