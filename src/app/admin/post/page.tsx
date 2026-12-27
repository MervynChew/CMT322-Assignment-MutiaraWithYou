import type { Metadata } from "next";
import { PastRoadblocksSync, RoadblocksSync } from "@/components/layout/roadblocks-sync";
import { AdminOnly } from "@/components/modules/gov/admin-only";
import { AdminPageHeader } from "@/components/modules/gov/admin-shell";
import { MapEditor } from "@/components/modules/gov/map-editor";

// <AdminOnly> checks the admin on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Post" };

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
      <MapEditor />
    </AdminOnly>
  );
}
