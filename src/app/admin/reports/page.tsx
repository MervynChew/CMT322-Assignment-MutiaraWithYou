import type { Metadata } from "next";
import { Suspense } from "react";
import { PastRoadblocksSync, RoadblocksSync } from "@/components/layout/roadblocks-sync";
import { AdminOnly } from "@/components/modules/gov/admin-only";
import { ReportsWorkspace } from "@/components/modules/gov/reports-workspace";
import { getAdminReports } from "@/lib/data/reports";

// <AdminOnly> checks the admin on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Reports" };

/** All citizen reports, read on the server. The data function checks the admin again. */
async function AllReports() {
  return <ReportsWorkspace feed={await getAdminReports()} />;
}

export default function AdminReportsPage() {
  return (
    <AdminOnly>
      <RoadblocksSync />
      <PastRoadblocksSync />
      {/* Links with ?ticket=RPT-xxxx use useSearchParams, which needs a Suspense boundary too. */}
      <Suspense fallback={<ReportsWorkspace feed={null} />}>
        <AllReports />
      </Suspense>
    </AdminOnly>
  );
}
