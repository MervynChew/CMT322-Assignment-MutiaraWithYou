import type { Metadata } from "next";
import { Suspense } from "react";
import { RoadblocksSync } from "@/components/layout/roadblocks-sync";
import { AdminOnly } from "@/components/modules/gov/admin-only";
import { AdminDashboard } from "@/components/modules/gov/admin-dashboard";
import { StationProgressPanel } from "@/components/modules/gov/station-progress-panel";
import { getStations } from "@/lib/data/stations";

// <AdminOnly> checks the admin on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Dashboard" };

/** The station panel, read on the server. It is the same public list the home page shows. */
async function AdminStations() {
  return <StationProgressPanel feed={await getStations()} />;
}

export default function AdminDashboardPage() {
  return (
    <AdminOnly>
      <RoadblocksSync />
      <AdminDashboard
        stationProgress={
          <Suspense fallback={<StationProgressPanel feed={null} />}>
            <AdminStations />
          </Suspense>
        }
      />
    </AdminOnly>
  );
}
