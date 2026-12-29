"use client";

import { useEffect } from "react";
import type { PastRoadblockFeed, ReportCountsFeed, RoadblockFeed } from "@/lib/types";
import { useStore } from "@/store/useStore";

/**
 * Browser part: puts the server's list into the screen state, so the map, the home page and the admin
 * pages all draw the same roadblocks. It shows nothing itself. After a post, Next.js renders the page
 * again, so this runs again with the new list.
 */
export function RoadblocksHydrator({ feed }: { feed: RoadblockFeed }) {
  useEffect(() => {
    useStore.getState().showRoadblocks(feed);
  }, [feed]);
  return null;
}

/** The same for the public number of reports of each roadblock. */
export function ReportCountsHydrator({ feed }: { feed: ReportCountsFeed }) {
  useEffect(() => {
    useStore.getState().showReportCounts(feed);
  }, [feed]);
  return null;
}

/** The same for the past roadblocks (admin pages only). */
export function PastRoadblocksHydrator({ feed }: { feed: PastRoadblockFeed }) {
  useEffect(() => {
    useStore.getState().showPastRoadblocks(feed);
  }, [feed]);
  return null;
}
