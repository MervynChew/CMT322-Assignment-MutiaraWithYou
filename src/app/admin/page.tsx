import type { Metadata } from "next";
import { RoadblocksSync } from "@/components/layout/roadblocks-sync";
import { AdminOnly } from "@/components/modules/gov/admin-only";
import { AdminDashboard } from "@/components/modules/gov/admin-dashboard";

// <AdminOnly> checks the admin on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Dashboard" };

export default function AdminDashboardPage() {
  return (
    <AdminOnly>
      <RoadblocksSync />
      <AdminDashboard />
    </AdminOnly>
  );
}
