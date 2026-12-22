import type { Metadata } from "next";
import { AdminOnly } from "@/components/modules/gov/admin-only";
import { AdminProfile } from "@/components/modules/gov/admin-profile";

// <AdminOnly> checks the admin on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Profile" };

export default function AdminProfilePage() {
  return (
    <AdminOnly>
      <AdminProfile />
    </AdminOnly>
  );
}
