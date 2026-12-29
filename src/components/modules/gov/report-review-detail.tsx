"use client";

import Link from "next/link";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Mail,
  MapPin,
  MapPinned,
  History,
  Star,
  Tag,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ClosureBadge, StatusBadge } from "@/components/shared/status-badges";
import { cn } from "@/lib/utils";
import { AREAS } from "@/lib/mock-data";
import { formatDateTime, isOverdue, relativeTime } from "@/lib/time";
import type { ArchivedRoadblock, Report, Roadblock } from "@/lib/types";
import { useMinuteNow } from "@/hooks/use-now";
import type { ReviewReports } from "@/hooks/use-report-review";
import { reviewProblem } from "@/lib/report-review";
import { findRoadblock, useStore } from "@/store/useStore";
import { categoryLabel, HandlingLog, ReportSheet } from "@/components/shared/report-paper";

/* ---------- Summary frame ---------- */

function SummaryFrame({
  report,
  roadblock,
  past,
  siblings,
  review,
  onOpen,
}: {
  report: Report;
  roadblock?: Roadblock;
  /** Set when the roadblock has since come off the public map. */
  past?: ArchivedRoadblock;
  siblings: Report[];
  review: ReviewReports;
  onOpen: (id: string) => void;
}) {
  const now = useMinuteNow();
  const area = AREAS.find((a) => a.id === report.areaId);
  const first = report.entries[0];
  const latest = report.entries[report.entries.length - 1];
  const starProblem = reviewProblem(report, report.focused ? "unfocused" : "focused");
  const statusProblem = reviewProblem(report, report.viewed ? "unviewed" : "viewed");

  const rows: { icon: typeof Clock; label: string; value: React.ReactNode }[] = [
    { icon: UserRound, label: "Reporter", value: report.reporterName },
    { icon: Mail, label: "Contact", value: report.reporterEmail },
    { icon: Tag, label: "Category", value: categoryLabel(first.category) },
    { icon: Clock, label: "Filed", value: `${formatDateTime(report.createdAt)}${now ? ` · ${relativeTime(report.createdAt, now)}` : ""}` },
    { icon: Clock, label: "Last update", value: formatDateTime(latest.at) },
  ];

  return (
    <aside className="space-y-4 lg:sticky lg:top-24">
      <div className="overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-sm">
        <div className="bg-linear-to-br from-blue-950 to-blue-800 p-5 text-white">
          <p className="font-mono text-xs text-blue-300">{report.id}</p>
          <h2 className="mt-1 text-lg leading-snug font-semibold">{report.road}</h2>
          <p className="flex items-center gap-1 text-sm text-slate-300">
            <MapPin className="size-3.5" /> {area?.name ?? "—"}
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                report.viewed ? "bg-emerald-400/20 text-emerald-200" : "bg-amber-400/20 text-amber-200",
              )}
            >
              {report.viewed ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
              {report.viewed ? "Viewed" : "Pending review"}
            </span>
            {report.focused && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-xs font-semibold text-amber-200">
                <Star className="size-3 fill-current" /> Focus
              </span>
            )}
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs">
              {report.entries.length} entr{report.entries.length === 1 ? "y" : "ies"}
            </span>
          </div>
        </div>

        <dl className="divide-y divide-slate-100 px-5">
          {rows.map((r) => (
            <div key={r.label} className="flex items-start gap-3 py-3 text-sm">
              <r.icon className="mt-0.5 size-4 shrink-0 text-slate-400" />
              <dt className="w-28 shrink-0 text-slate-500">{r.label}</dt>
              <dd className="min-w-0 flex-1 font-medium break-words">{r.value}</dd>
            </div>
          ))}
        </dl>

        <div className="grid grid-cols-2 gap-2 border-t border-slate-100 p-4">
          <Button
            className={cn(
              "col-span-2 h-10 rounded-full aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
              report.focused
                ? "border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                : "bg-amber-400 text-amber-950 hover:bg-amber-300",
            )}
            onClick={() => review([report.id], report.focused ? "unfocused" : "focused")}
            aria-pressed={!!report.focused}
            aria-disabled={!!starProblem}
            title={starProblem ?? undefined}
          >
            <Star className={cn(report.focused && "fill-current")} />
            {report.focused ? "In focus · remove" : "Add to focus"}
          </Button>
          <Button
            className={cn("h-10 rounded-full aria-disabled:cursor-not-allowed aria-disabled:opacity-50", !report.viewed && "bg-blue-700 hover:bg-blue-800")}
            variant={report.viewed ? "outline" : "default"}
            aria-disabled={!!statusProblem}
            title={statusProblem ?? undefined}
            onClick={() => review([report.id], report.viewed ? "unviewed" : "viewed")}
          >
            {report.viewed ? <EyeOff /> : <Eye />}
            {report.viewed ? "Mark pending" : "Mark viewed"}
          </Button>
          <Button asChild variant="outline" className="h-10 rounded-full">
            <Link href="/admin/post">
              <MapPinned /> Fix in Post
            </Link>
          </Button>
        </div>
      </div>

      {roadblock && (
        <div className="rounded-3xl border border-slate-200/70 bg-white p-5 shadow-sm">
          <p className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">Roadblock on record</p>
          <div className="flex flex-wrap gap-1.5">
            {past ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                <History className="size-3" /> Past roadblock · {past.reason === "done" ? "marked as done" : "removed"} {formatDateTime(past.at)}
              </span>
            ) : (
              <StatusBadge status={roadblock.status} overdue={now !== null && isOverdue(roadblock, now)} />
            )}
            <ClosureBadge roadblock={roadblock} />
          </div>
          <p className="mt-2 text-sm text-slate-600">{roadblock.description}</p>
        </div>
      )}

      {siblings.length > 0 && (
        <div className="rounded-3xl border border-slate-200/70 bg-white p-5 shadow-sm">
          <p className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">Other reports on this roadblock</p>
          <ul className="space-y-1">
            {siblings.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => onOpen(s.id)} className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm hover:bg-slate-50">
                  <span className="font-mono text-xs text-blue-700">{s.id}</span>
                  <span className="min-w-0 flex-1 truncate text-slate-600">{s.reporterName}</span>
                  {s.focused && <Star className="size-3 fill-amber-400 text-amber-400" />}
                  <span className={cn("size-2 rounded-full", s.viewed ? "bg-emerald-500" : "bg-amber-400")} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}

export function ReportReviewDetail({
  reports,
  waiting,
  review,
  reportId,
  onBack,
  onOpen,
  orderedIds,
}: {
  reports: Report[];
  /** Why the reports are not here (yet), or null. */
  waiting: string | null;
  review: ReviewReports;
  reportId: string;
  onBack: () => void;
  onOpen: (id: string) => void;
  /** Report order of the list the admin came from, for prev/next. */
  orderedIds: string[];
}) {
  const report = reports.find((r) => r.id === reportId);
  const roadblock = useStore((s) => findRoadblock(s, report?.roadblockId));
  const past = useStore((s) => s.archive.find((a) => a.roadblock.id === report?.roadblockId));

  if (!report) {
    return (
      <div className="rounded-3xl bg-white p-10 text-center shadow-sm">
        <p role="status" className="text-slate-600">{waiting ?? `Report ${reportId} was not found.`}</p>
        <Button variant="outline" className="mt-4 rounded-full" onClick={onBack}>
          <ArrowLeft /> Back to all reports
        </Button>
      </div>
    );
  }

  const siblings = reports.filter((r) => r.roadblockId === report.roadblockId && r.id !== report.id);
  const idx = orderedIds.indexOf(report.id);
  const prev = idx > 0 ? orderedIds[idx - 1] : null;
  const next = idx >= 0 && idx < orderedIds.length - 1 ? orderedIds[idx + 1] : null;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Button variant="outline" className="h-10 rounded-full bg-white shadow-sm" onClick={onBack}>
          <ArrowLeft /> All reports
        </Button>
        <div className="ml-auto flex items-center gap-2 text-sm text-slate-500">
          {idx >= 0 && <span className="tabular-nums">{idx + 1} of {orderedIds.length}</span>}
          <Button variant="outline" size="icon" className="rounded-full bg-white shadow-sm" disabled={!prev} onClick={() => prev && onOpen(prev)} aria-label="Previous report">
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon" className="rounded-full bg-white shadow-sm" disabled={!next} onClick={() => next && onOpen(next)} aria-label="Next report">
            <ChevronRight />
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start">
        <SummaryFrame report={report} roadblock={roadblock} past={past} siblings={siblings} review={review} onOpen={onOpen} />
        <div className="space-y-8">
          <p className="text-xs font-semibold tracking-widest text-blue-800/70 uppercase">
            Submitted form{report.entries.length > 1 ? ` · ${report.entries.length - 1} continuation sheet${report.entries.length > 2 ? "s" : ""}` : ""}
          </p>
          {report.entries.map((e, i) => (
            <ReportSheet key={i} report={report} entry={e} index={i} />
          ))}
          <HandlingLog report={report} audience="admin" />
        </div>
      </div>
    </div>
  );
}
