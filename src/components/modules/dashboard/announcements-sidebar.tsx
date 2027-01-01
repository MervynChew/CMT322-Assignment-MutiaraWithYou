"use client";

import { useState } from "react";
import { CalendarDays, ChevronRight, CloudOff, MapPin, Megaphone, type LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { areaText } from "@/lib/areas";
import { cn } from "@/lib/utils";
import { formatShortDate, relativeTime, periodText } from "@/lib/time";
import type { Announcement, AnnouncementFeed } from "@/lib/types";
import { useMinuteNow } from "@/hooks/use-now";
import { AnnouncementDialog, PRIORITY } from "@/components/shared/announcement-dialog";
import { PdfChip } from "@/components/shared/pdf-chip";

/** The list, once the server has read it; null while it is still loading. */
export const feedItems = (feed: AnnouncementFeed | null): Announcement[] => (feed?.status === "ok" ? feed.announcements : []);

/** Blue header of a list panel: the announcements, and the alerts in the navbar. `children` go on the right. */
export function PanelHeader({
  icon: Icon,
  title,
  subtitle,
  className,
  children,
}: {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("flex items-center gap-3 bg-linear-to-r from-blue-800 to-blue-600 p-5 text-white", className)}>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-white/15">
        <Icon className="size-5" />
      </span>
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="text-xs text-blue-100">{subtitle}</p>
      </div>
      {children}
    </div>
  );
}

/** Header shared by the sidebar and the navbar panel. The count shows once the list has loaded. */
export function AnnouncementsHeader({ count, className }: { count?: number; className?: string }) {
  return (
    <PanelHeader icon={Megaphone} title="Announcements" subtitle="Official updates from Mutiara Line Ops" className={className}>
      {count !== undefined && <span className="ml-auto rounded-full bg-white/20 px-2 py-0.5 text-xs font-semibold">{count}</span>}
    </PanelHeader>
  );
}

/** Announcement cards; `onOpen` shows the full notice. */
export function AnnouncementList({
  announcements,
  onOpen,
  className,
}: {
  announcements: Announcement[];
  onOpen: (id: string) => void;
  className?: string;
}) {
  const now = useMinuteNow();
  return (
    <ol className={cn("space-y-3 p-4", className)}>
      {announcements.map((a) => {
        const p = PRIORITY[a.priority];
        const period = periodText(a);
        return (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => onOpen(a.id)}
              className="group w-full rounded-2xl border border-slate-100 bg-slate-50/60 p-4 text-left transition-[background-color,border-color,box-shadow] hover:border-blue-200 hover:bg-white hover:shadow-md focus-visible:ring-3 focus-visible:ring-blue-500/40 focus-visible:outline-none"
            >
              <div className="flex items-center gap-2 text-xs">
                <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-semibold", p.chip)}>
                  <span className={cn("size-1.5 rounded-full", p.dot)} /> {p.label}
                </span>
                <span className="ml-auto text-slate-400">{now ? relativeTime(a.date, now) : formatShortDate(a.date)}</span>
              </div>
              <h3 className="mt-2 flex items-start gap-1 text-sm leading-snug font-semibold">
                <span className="flex-1">{a.title}</span>
                <ChevronRight className="mt-0.5 size-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-blue-600" />
              </h3>
              <p className="mt-1 line-clamp-3 text-sm text-slate-600">{a.body}</p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-slate-600 ring-1 ring-slate-200">
                  <MapPin className="size-3 shrink-0" /> {areaText(a.areaIds, 2)}
                </span>
                {period && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-slate-600 ring-1 ring-slate-200">
                    <CalendarDays className="size-3" /> {period}
                  </span>
                )}
                {a.pdfName && <PdfChip name={a.pdfName} />}
              </div>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The list in every state: loading (grey placeholders), could not load, nothing posted yet,
 * or the announcement cards. Shared by the sidebar and the navbar panel.
 */
export function AnnouncementFeedList({
  feed,
  onOpen,
  className,
}: {
  feed: AnnouncementFeed | null;
  onOpen: (id: string) => void;
  className?: string;
}) {
  if (!feed) {
    return (
      <div className={cn("space-y-3 p-4", className)} aria-busy="true" aria-label="Loading announcements">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-28 rounded-2xl" />
        ))}
      </div>
    );
  }
  if (feed.status === "failed") {
    return (
      <div className={cn("p-4", className)}>
        <p role="status" className="flex items-start gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-100">
          <CloudOff className="mt-0.5 size-4 shrink-0" />
          Announcements can&apos;t be loaded right now. Please try again in a minute.
        </p>
      </div>
    );
  }
  if (!feed.announcements.length) {
    return (
      <p className={cn("p-8 text-center text-sm text-slate-500", className)}>
        No announcements yet. Official updates from the MRT Corp team will appear here.
      </p>
    );
  }
  return <AnnouncementList announcements={feed.announcements} onOpen={onOpen} className={className} />;
}

/**
 * Right-hand column on large screens. Smaller screens open the list from the navbar instead.
 * The server reads the list (src/lib/data/announcements.ts); `feed` is null while it loads.
 */
export function AnnouncementsSidebar({ feed }: { feed: AnnouncementFeed | null }) {
  const announcements = feedItems(feed);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = announcements.find((a) => a.id === openId) ?? null;

  return (
    <aside className="hidden flex-col overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-sm lg:sticky lg:top-24 lg:flex lg:max-h-[calc(100vh-7.5rem)]">
      <AnnouncementsHeader count={feed?.status === "ok" ? announcements.length : undefined} />
      <AnnouncementFeedList feed={feed} onOpen={setOpenId} className="scroll-inset flex-1 overflow-y-auto" />
      <AnnouncementDialog announcement={open} onOpenChange={(o) => !o && setOpenId(null)} />
    </aside>
  );
}
