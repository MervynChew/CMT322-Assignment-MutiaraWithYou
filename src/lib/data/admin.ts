import "server-only";
import type { Viewer } from "@/lib/types";
import { getCheckedViewer } from "./viewer";

export type Admin = Exclude<Viewer, { role: "guest" }>;

/**
 * Call this first in every function that reads admin data, and in every admin Server Action.
 * The admin layout and <AdminOnly> only decide what the screen shows; this protects the data.
 * It asks Supabase Auth (getUser), so a login cookie copied before sign-out fails here.
 * Throws when the person is not an admin, so a forgotten `if` can never let data through.
 */
export async function requireAdmin(): Promise<Admin> {
  const viewer = await getCheckedViewer();
  if (viewer.role !== "admin") throw new Error("Only admins can do this.");
  return viewer;
}
