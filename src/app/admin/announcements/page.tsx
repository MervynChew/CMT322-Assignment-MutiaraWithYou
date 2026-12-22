import type { Metadata } from "next";
import { AdminOnly } from "@/components/modules/gov/admin-only";
import { AnnouncementsManager } from "@/components/modules/gov/announcements-manager";

// <AdminOnly> checks the admin on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Announcements" };

export default function AdminAnnouncementsPage() {
  return (
    <AdminOnly>
      <AnnouncementsManager />
    </AdminOnly>
  );
}
