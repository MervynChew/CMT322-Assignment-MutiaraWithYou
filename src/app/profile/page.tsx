import type { Metadata } from "next";
import { Suspense } from "react";
import { RoadblocksSync } from "@/components/layout/roadblocks-sync";
import { ProfileView, ReportsFiledStat } from "@/components/modules/user/profile-view";
import { getMyReportCount } from "@/lib/data/reports";

export const metadata: Metadata = { title: "Profile" };

/** How many reports the person sent, counted on the server. */
async function ReportsFiled() {
  return <ReportsFiledStat count={await getMyReportCount()} />;
}

export default function ProfilePage() {
  return (
    <main className="px-4 pt-24 pb-16 sm:px-6">
      <RoadblocksSync />
      <ProfileView
        reportsFiled={
          <Suspense fallback={<ReportsFiledStat count={null} />}>
            <ReportsFiled />
          </Suspense>
        }
      />
    </main>
  );
}
