import type { Metadata } from "next";
import { Suspense } from "react";
import { RoadblocksSync } from "@/components/layout/roadblocks-sync";
import { AdminOnly } from "@/components/modules/gov/admin-only";
import { AdminDashboard } from "@/components/modules/gov/admin-dashboard";
import { StationProgressPanel } from "@/components/modules/gov/station-progress-panel";
import { getAdminReports } from "@/lib/data/reports";
import { getStations } from "@/lib/data/stations";

// <AdminOnly> checks the admin on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Dashboard" };

/** The station panel, read on the server. It is the same public list the home page shows. */
async function AdminStations() {
  return <StationProgressPanel feed={await getStations()} />;
}

const stationProgress = (
  <Suspense fallback={<StationProgressPanel feed={null} />}>
    <AdminStations />
  </Suspense>
);

/** The dashboard with the real citizen reports, read on the server. The data function checks the admin again. */
async function Dashboard() {
  return <AdminDashboard feed={await getAdminReports()} stationProgress={stationProgress} />;
}

export default function AdminDashboardPage() {
  return (
    <AdminOnly>
      <RoadblocksSync />
      {/* While the reports load, everything else already shows. */}
      <Suspense fallback={<AdminDashboard feed={null} stationProgress={stationProgress} />}>
        <Dashboard />
      </Suspense>
    </AdminOnly>
  );
}
