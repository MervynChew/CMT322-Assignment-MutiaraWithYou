"use client";

import { useState } from "react";
import { ArrowLeft, CalendarDays, Download, ExternalLink, FileText, MapPin, Megaphone, PencilLine, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { areaText } from "@/lib/areas";
import { cn } from "@/lib/utils";
import { formatDateTime, periodText } from "@/lib/time";
import type { Announcement } from "@/lib/types";

export const PRIORITY: Record<Announcement["priority"], { label: string; dot: string; chip: string; band: string }> = {
  urgent: { label: "Urgent", dot: "bg-red-500", chip: "bg-red-50 text-red-700", band: "from-red-600 to-rose-500" },
  important: { label: "Important", dot: "bg-amber-500", chip: "bg-amber-50 text-amber-800", band: "from-amber-500 to-orange-500" },
  info: { label: "Info", dot: "bg-blue-500", chip: "bg-blue-50 text-blue-800", band: "from-blue-800 to-blue-600" },
};

/** One short fact in the announcement: a small label with its value under it. */
function Fact({ icon: Icon, label, className, children }: { icon: typeof MapPin; label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="flex items-center gap-1.5 text-xs text-slate-500">
        <Icon className="size-3.5 shrink-0 text-blue-600 max-[359px]:hidden" /> {label}
      </dt>
      <dd className="mt-0.5 text-[13px] leading-snug font-medium text-slate-900">{children}</dd>
    </div>
  );
}

/** Announcement details with an in-dialog PDF viewer. */
export function AnnouncementDialog({
  announcement,
  updatedAt,
  onOpenChange,
}: {
  announcement: Announcement | null;
  /** When it was edited. Only the bell knows this, and only for an alert about an edit. */
  updatedAt?: string;
  onOpenChange: (open: boolean) => void;
}) {
  const [viewing, setViewing] = useState(false);
  const [prevId, setPrevId] = useState(announcement?.id);
  if (announcement?.id !== prevId) {
    // Opening a different announcement always starts on the details view.
    setPrevId(announcement?.id);
    setViewing(false);
  }
  const a = announcement;
  const p = a ? PRIORITY[a.priority] : PRIORITY.info;
  const period = a ? periodText(a) : null;

  return (
    <Dialog open={a !== null} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          // grid-cols-1 keeps the content as wide as the dialog, so a long PDF name is cut with "…".
          "grid-cols-1 gap-0 overflow-hidden rounded-3xl p-0 transition-[max-width] duration-300",
          viewing
            ? "sm:max-w-4xl"
            : "sm:max-w-lg *:data-[slot=dialog-close]:text-white *:data-[slot=dialog-close]:hover:bg-white/20 *:data-[slot=dialog-close]:hover:text-white",
        )}
      >
        {a && !viewing && (
          // A long notice scrolls under its title, so the title and the close button always stay on screen.
          <div className="flex max-h-[85dvh] flex-col">
            <div className={cn("shrink-0 bg-linear-to-br px-5 pt-6 pb-5 text-white sm:px-6", p.band)}>
              <div className="flex flex-wrap gap-2 pr-8">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold">
                  <Megaphone className="size-3" /> {p.label}
                </span>
                {updatedAt && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                    <PencilLine className="size-3" /> Announcement updated
                  </span>
                )}
              </div>
              <DialogHeader className="mt-3 text-left">
                <DialogTitle className="text-xl leading-tight wrap-anywhere text-white sm:text-2xl">{a.title}</DialogTitle>
                <DialogDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-white/80">
                  <span className="inline-flex items-center gap-1"><UserRound className="size-3.5" /> {a.author}</span>
                  <span>Posted {formatDateTime(a.date)}</span>
                  {updatedAt && <span>Updated {formatDateTime(updatedAt)}</span>}
                </DialogDescription>
              </DialogHeader>
            </div>
            <div className="min-h-0 space-y-4 overflow-y-auto p-5 sm:p-6">
              <dl className={cn("grid gap-3 rounded-2xl bg-blue-50/60 px-3.5 py-2.5 ring-1 ring-blue-100", period && "grid-cols-2")}>
                <Fact icon={MapPin} label="Affected location">{areaText(a.areaIds)}</Fact>
                {period && <Fact icon={CalendarDays} label="Effective period" className="border-l border-blue-100 pl-3">{period}</Fact>}
              </dl>
              <p className="text-[15px] leading-relaxed wrap-anywhere whitespace-pre-line text-slate-700">{a.body}</p>
              {a.pdfName && (
                <div className="flex items-center gap-3 rounded-2xl border border-red-100 bg-red-50/40 p-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-600 text-[10px] font-bold text-white">PDF</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium" title={a.pdfName}>{a.pdfName}</p>
                    <p className="truncate text-xs text-slate-500">{a.pdfUrl ? "Attached document" : "Preview not available"}</p>
                  </div>
                  {a.pdfUrl && (
                    <Button size="sm" className="shrink-0 rounded-full bg-blue-700 hover:bg-blue-800" onClick={() => setViewing(true)} aria-label="View PDF">
                      <FileText /> View<span className="max-sm:hidden"> PDF</span>
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {a && viewing && a.pdfUrl && (
          <div className="flex h-[80vh] flex-col">
            <div className="flex items-center gap-2 border-b border-slate-100 py-2.5 pr-12 pl-3">
              <Button variant="ghost" size="sm" className="rounded-full" onClick={() => setViewing(false)}>
                <ArrowLeft /> Back
              </Button>
              <DialogTitle className="min-w-0 flex-1 truncate text-sm font-medium">{a.pdfName}</DialogTitle>
              <DialogDescription className="sr-only">PDF attachment for {a.title}</DialogDescription>
              <Button asChild variant="outline" size="sm" className="rounded-full">
                <a href={a.pdfUrl} download={a.pdfName}>
                  <Download /> <span className="hidden sm:inline">Download</span>
                </a>
              </Button>
              <Button asChild variant="outline" size="sm" className="rounded-full">
                <a href={a.pdfUrl} target="_blank" rel="noreferrer">
                  <ExternalLink /> <span className="hidden sm:inline">New tab</span>
                </a>
              </Button>
            </div>
            <iframe src={a.pdfUrl} title={a.pdfName} className="w-full flex-1 bg-slate-100" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
