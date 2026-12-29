import { Suspense } from "react";
import { getReportCounts } from "@/lib/data/reports";
import { getPastRoadblocks, getRoadblocks } from "@/lib/data/roadblocks";
import { PastRoadblocksHydrator, ReportCountsHydrator, RoadblocksHydrator } from "./roadblocks-hydrator";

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

async function LoadReportCounts() {
  return <ReportCountsHydrator feed={await getReportCounts()} />;
}

/**
 * The public number of reports of each roadblock, for the home page and the map. On its own, so the
 * roadblocks never wait for it, and still show when only the numbers can't be read.
 */
export function ReportCountsSync() {
  return (
    <Suspense fallback={null}>
      <LoadReportCounts />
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
