"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { FilePlus2, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AuthGate } from "@/components/shared/auth-gate";
import { RoadblocksNotice } from "@/components/shared/roadblocks-notice";
import type { ReportsFeed } from "@/lib/types";
import { useStore } from "@/store/useStore";
import { ReportForm, type ReportPrefill } from "./report-form";
import { ReportHistory } from "./report-history";

/** What a link such as /reports?tab=new&roadblock=<id>&at=… asks the page to show. */
function prefillFrom(params: { get(name: string): string | null }, key: string): ReportPrefill | null {
  const roadblockId = params.get("roadblock");
  if (!roadblockId) return null;
  return { roadblockId, observedAt: params.get("at") ?? undefined, key, from: "map" };
}

export function ReportsView({ feed }: { feed: ReportsFeed }) {
  const params = useSearchParams();
  const role = useStore((s) => s.role);
  const me = useStore((s) => s.sessionUserId);
  // This page can stay in the browser's memory after someone signs out. So show only the reports of
  // the person who is signed in now, never the ones of the person before.
  const reports = feed.status === "ok" ? feed.reports.filter((r) => r.userId === me) : [];
  // The form needs the list of roadblocks: a report is always about one of them.
  const status = useStore((s) => s.roadblocksStatus);
  const canReport = useStore((s) => s.roadblocks.some((r) => r.status !== "completed"));
  const linkKey = params.toString();
  const [tab, setTab] = useState(params.get("tab") === "mine" ? "mine" : "new");
  const [prefill, setPrefill] = useState<ReportPrefill | null>(() => prefillFrom(params, linkKey));

  // The page stays mounted between visits, so follow links that arrive later too
  // (e.g. "Report inaccuracy" on the map opens a new, filled-in report).
  const [prevLinkKey, setPrevLinkKey] = useState(linkKey);
  if (linkKey !== prevLinkKey) {
    setPrevLinkKey(linkKey);
    const next = prefillFrom(params, linkKey);
    if (params.get("tab") === "mine") setTab("mine");
    else if (next || params.get("tab") === "new") setTab("new");
    if (next) setPrefill(next);
  }

  if (role === "admin") {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
        <p>You&apos;re signed in as an admin. Only citizens can send a report.</p>
        <Button asChild className="mt-4 rounded-full bg-blue-700 hover:bg-blue-800">
          <Link href="/admin/reports">Open citizen reports</Link>
        </Button>
      </div>
    );
  }

  return (
    <AuthGate
      title="Sign in to report an issue"
      description="Reports are linked to your account so the operations team can follow up with you."
      perks={[
        "Report closures that don't match the road",
        "Track each report from submitted to reviewed",
        "Add updates while a report is pending review",
      ]}
    >
      <Tabs value={tab} onValueChange={setTab}>
        <div className="mb-6 flex justify-center">
          <TabsList className="h-11 rounded-full bg-white p-1 shadow-sm ring-1 ring-slate-200">
            <TabsTrigger value="new" className="rounded-full px-5 data-active:bg-blue-700 data-active:text-white">
              <FilePlus2 /> New report
            </TabsTrigger>
            <TabsTrigger value="mine" className="rounded-full px-5 data-active:bg-blue-700 data-active:text-white">
              <History /> My reports
            </TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="new">
          {status === "ok" && canReport ? (
            <ReportForm
              reports={reports}
              prefill={prefill}
              onSubmitted={() => {
                setTab("mine");
                setPrefill(null);
              }}
            />
          ) : (
            <div className="mx-auto max-w-2xl">
              <RoadblocksNotice />
              {status !== "failed" && (
                <p role="status" className="rounded-3xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
                  {status === "loading" ? "Loading the roadblocks…" : "There are no roadblocks on the map right now, so there is nothing to report."}
                </p>
              )}
            </div>
          )}
        </TabsContent>
        <TabsContent value="mine">
          {feed.status === "failed" ? (
            <p role="alert" className="mx-auto max-w-3xl rounded-3xl border border-dashed border-amber-300 bg-amber-50 p-10 text-center text-sm text-amber-950">
              <b className="font-semibold">We couldn&apos;t load your reports.</b> They are still saved. Refresh the page to try again.
            </p>
          ) : (
            <ReportHistory
              reports={reports}
              onAddUpdate={(id) => {
                setPrefill({ roadblockId: id, key: `update-${id}-${Date.now()}`, from: "update" });
                setTab("new");
              }}
            />
          )}
        </TabsContent>
      </Tabs>
    </AuthGate>
  );
}
