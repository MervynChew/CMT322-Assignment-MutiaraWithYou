import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportCountsSync, RoadblocksSync } from "@/components/layout/roadblocks-sync";
import { MapExplorer, MapSkeleton } from "@/components/modules/map/map-explorer";
import { getStations } from "@/lib/data/stations";

export const metadata: Metadata = { title: "Live Map & Route Checker" };

/** The map, with the LRT line and its stations read on the server from the database. */
async function MapWithLine() {
  return <MapExplorer stationFeed={await getStations()} />;
}

export default function MapPage() {
  return (
    <main className="h-dvh">
      <RoadblocksSync />
      <ReportCountsSync />
      {/* Reading the line, and useSearchParams (links like ?station=S11), need a Suspense boundary */}
      <Suspense fallback={<MapSkeleton />}>
        <MapWithLine />
      </Suspense>
    </main>
  );
}
