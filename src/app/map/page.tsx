import type { Metadata } from "next";
import { Suspense } from "react";
import { RoadblocksSync } from "@/components/layout/roadblocks-sync";
import { MapExplorer, MapSkeleton } from "@/components/modules/map/map-explorer";

export const metadata: Metadata = { title: "Live Map & Route Checker" };

export default function MapPage() {
  return (
    <main className="h-dvh">
      <RoadblocksSync />
      {/* useSearchParams (deep links like ?station=S11) needs a Suspense boundary */}
      <Suspense fallback={<MapSkeleton />}>
        <MapExplorer />
      </Suspense>
    </main>
  );
}
