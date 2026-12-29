"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { FileText, Hourglass, Star } from "lucide-react";
import { useReportReview } from "@/hooks/use-report-review";
import { needReview } from "@/lib/report-review";
import type { ReportsFeed } from "@/lib/types";
import { AdminPageHeader, HeaderStat } from "./admin-shell";
import { ReportReviewDetail } from "./report-review-detail";
import { ReportReviewTable } from "./report-review-table";

/** The admin's Reports page: the list, or one report (?ticket=RPT-1001). `feed` is null while the server reads. */
export function ReportsWorkspace({ feed }: { feed: ReportsFeed | null }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { reports, waiting, review } = useReportReview(feed);
  const ticket = params.get("ticket");

  const orderedIds = [...reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((r) => r.id);
  const pending = reports.filter((r) => !r.viewed).length;
  const focused = reports.filter((r) => r.focused).length;

  /** The report that was just clicked, until it is on the screen. */
  const opening = useRef<string | null>(null);
  function open(id: string) {
    opening.current = id;
    router.push(`${pathname}?ticket=${id}`, { scroll: true });
  }

  /** Opening a report counts as the admin viewing it. */
  const markOpened = useEffectEvent(async (id: string) => {
    if (opening.current !== id) return; // opened with a link or a refresh, not with a click here
    opening.current = null;
    if (!needReview(reports, [id], "viewed").length) return;
    if (await review([id], "viewed")) {
      toast(`${id} marked as viewed`, { action: { label: "Undo", onClick: () => review([id], "unviewed") } });
    }
  });
  // Runs once the report is on the screen. Saving in the click itself would hold the page back until
  // the database has answered.
  useEffect(() => {
    if (ticket) markOpened(ticket);
  }, [ticket]);

  if (ticket) {
    return (
      <>
        <AdminPageHeader eyebrow="Reports" title={`Report ${ticket}`} description="The summary, and the form as it was sent." />
        <ReportReviewDetail
          reports={reports}
          waiting={waiting}
          review={review}
          reportId={ticket}
          orderedIds={orderedIds}
          onOpen={open}
          onBack={() => router.push(pathname)}
        />
      </>
    );
  }

  return (
    <>
      <AdminPageHeader
        eyebrow="Reports"
        title="Citizen reports"
        description="Roadblock issues sent in by the public."
        stats={
          <>
            <HeaderStat icon={FileText} value={waiting ? "–" : reports.length} label="reports" />
            <HeaderStat icon={Hourglass} value={waiting ? "–" : pending} label="pending review" tone="bg-amber-400 text-amber-950" />
            <HeaderStat icon={Star} value={waiting ? "–" : focused} label="in focus" tone="bg-amber-200 text-amber-900" />
          </>
        }
      />
      <ReportReviewTable reports={reports} waiting={waiting} review={review} onOpen={open} />
    </>
  );
}
