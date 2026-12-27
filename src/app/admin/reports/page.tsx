import type { Metadata } from "next";
import { Suspense } from "react";
import { PastRoadblocksSync, RoadblocksSync } from "@/components/layout/roadblocks-sync";
import { AdminOnly } from "@/components/modules/gov/admin-only";
import { ReportsWorkspace } from "@/components/modules/gov/reports-workspace";

// <AdminOnly> checks the admin on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Reports" };

export default function AdminReportsPage() {
  return (
    <AdminOnly>
      <RoadblocksSync />
      <PastRoadblocksSync />
      {/* ?ticket=RPT-xxxx deep links use useSearchParams, which needs a Suspense boundary. */}
      <Suspense>
        <ReportsWorkspace />
      </Suspense>
    </AdminOnly>
  );
}
