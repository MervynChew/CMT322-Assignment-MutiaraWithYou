import { Suspense } from "react";
import { RoadblocksSync } from "@/components/layout/roadblocks-sync";
import { Hero } from "@/components/modules/dashboard/hero";
import { SolutionsGrid } from "@/components/modules/dashboard/solutions-grid";
import { Subscriptions } from "@/components/modules/dashboard/subscriptions";
import { RoadblockFeed } from "@/components/modules/dashboard/roadblock-feed";
import { StationLine } from "@/components/modules/dashboard/station-line";
import { AnnouncementsSidebar } from "@/components/modules/dashboard/announcements-sidebar";
import { getAnnouncements } from "@/lib/data/announcements";

/** The announcement column, with the list read on the server from the database. */
async function HomeAnnouncements() {
  return <AnnouncementsSidebar feed={await getAnnouncements()} />;
}

export default function HomePage() {
  return (
    <main className="mx-auto grid max-w-7xl gap-6 px-4 pt-24 pb-16 sm:px-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
      <RoadblocksSync />
      <div className="flex min-w-0 flex-col gap-10">
        <Hero />
        <SolutionsGrid />
        <Subscriptions />
        <StationLine />
        <RoadblockFeed />
      </div>
      {/* Read for each visit: grey placeholders show until the list arrives. */}
      <Suspense fallback={<AnnouncementsSidebar feed={null} />}>
        <HomeAnnouncements />
      </Suspense>
    </main>
  );
}
