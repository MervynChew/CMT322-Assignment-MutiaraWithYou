import type { Metadata } from "next";
import { Suspense } from "react";
import { PastRoadblocksSync, RoadblocksSync } from "@/components/layout/roadblocks-sync";
import { AdminOnly } from "@/components/modules/gov/admin-only";
import { AdminPageHeader } from "@/components/modules/gov/admin-shell";
import { MapEditor, MapEditorSkeleton } from "@/components/modules/gov/map-editor";
import { getStations } from "@/lib/data/stations";

// <AdminOnly> checks the admin on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Post" };

/** The canvas, with the LRT line and its stations read on the server from the database. */
async function EditorWithLine() {
  return <MapEditor stationFeed={await getStations()} />;
}

export default function AdminPostPage() {
  return (
    <AdminOnly>
      <RoadblocksSync />
      <PastRoadblocksSync />
      <AdminPageHeader
        eyebrow="Post"
        title="Roadblock canvas"
        description="Pick a closure tool and click the map to add a roadblock, or click a pin to edit it."
      />
      <Suspense fallback={<MapEditorSkeleton />}>
        <EditorWithLine />
      </Suspense>
    </AdminOnly>
  );
}
