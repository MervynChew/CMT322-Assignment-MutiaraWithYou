import type { Metadata } from "next";
import { Suspense } from "react";
import { RoadblocksSync } from "@/components/layout/roadblocks-sync";
import { ReportsView } from "@/components/modules/user/reports-view";
import { getMyReports } from "@/lib/data/reports";

export const metadata: Metadata = { title: "Reports" };

/** The form and "My reports", with the person's own reports read on the server from the database. */
async function MyReports() {
  return <ReportsView feed={await getMyReports()} />;
}

export default function ReportsPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 pt-24 pb-20 sm:px-6">
      <RoadblocksSync />
      <div className="mb-6 text-center">
        <p className="text-xs font-semibold tracking-widest text-blue-700 uppercase">Citizen reports</p>
        <h1 className="text-3xl font-bold tracking-tight">Help keep closure data accurate</h1>
        <p className="mx-auto mt-2 max-w-lg text-sm text-slate-500">
          File a report when a closure on the map doesn&apos;t match what you see on the road.
        </p>
      </div>
      <Suspense
        fallback={
          <p role="status" className="mx-auto max-w-2xl rounded-3xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
            Loading your reports…
          </p>
        }
      >
        <MyReports />
      </Suspense>
    </main>
  );
}
