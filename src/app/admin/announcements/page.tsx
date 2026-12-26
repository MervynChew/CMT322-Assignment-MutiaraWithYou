import type { Metadata } from "next";
import { AdminOnly } from "@/components/modules/gov/admin-only";
import { AnnouncementsManager } from "@/components/modules/gov/announcements-manager";
import { getAnnouncements } from "@/lib/data/announcements";

// <AdminOnly> checks the admin on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Announcements" };

/** The admin's list. It is the same public list everyone reads; <AdminOnly> decides who sees this page. */
async function AdminAnnouncements() {
  return <AnnouncementsManager feed={await getAnnouncements()} />;
}

export default function AdminAnnouncementsPage() {
  return (
    <AdminOnly>
      <AdminAnnouncements />
    </AdminOnly>
  );
}
