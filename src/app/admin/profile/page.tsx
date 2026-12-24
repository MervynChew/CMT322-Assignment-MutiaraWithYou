import type { Metadata } from "next";
import { AdminOnly } from "@/components/modules/gov/admin-only";
import { AdminProfile } from "@/components/modules/gov/admin-profile";
import { getAdminCheck } from "@/lib/data/admin";

// <AdminOnly> checks the admin on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Profile" };

/** Reads the real two-step sign-in status on the server (the same check <AdminOnly> just made). */
async function AdminProfileWithStatus() {
  const { totp } = await getAdminCheck();
  return <AdminProfile twoFactorSince={totp?.createdAt ?? null} />;
}

export default function AdminProfilePage() {
  return (
    <AdminOnly>
      <AdminProfileWithStatus />
    </AdminOnly>
  );
}
