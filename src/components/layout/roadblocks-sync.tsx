import { Suspense } from "react";
import { getPastRoadblocks, getRoadblocks } from "@/lib/data/roadblocks";
import { PastRoadblocksHydrator, RoadblocksHydrator } from "./roadblocks-hydrator";

async function LoadRoadblocks() {
  return <RoadblocksHydrator feed={await getRoadblocks()} />;
}

/**
 * Server part: reads the roadblocks from the database and hands them to the browser. Put it on every
 * page that shows roadblocks: then each visit gets the newest list. It waits inside its own <Suspense>,
 * so the rest of the page shows at once.
 */
export function RoadblocksSync() {
  return (
    <Suspense fallback={null}>
      <LoadRoadblocks />
    </Suspense>
  );
}

async function LoadPastRoadblocks() {
  return <PastRoadblocksHydrator feed={await getPastRoadblocks()} />;
}

/** The same for the past roadblocks. Only for admin pages, inside <AdminOnly>; the data function checks the admin again. */
export function PastRoadblocksSync() {
  return (
    <Suspense fallback={null}>
      <LoadPastRoadblocks />
    </Suspense>
  );
}
