"use client";

import { useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, ChevronRight, CloudOff, MapPin, Megaphone, PencilLine } from "lucide-react";
import { AnnouncementDialog, PRIORITY } from "@/components/shared/announcement-dialog";
import { PanelHeader } from "@/components/modules/dashboard/announcements-sidebar";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { useAlerts } from "@/hooks/use-alerts";
import { useMinuteNow } from "@/hooks/use-now";
import { whyNoAlerts } from "@/lib/alerts";
import { areaText } from "@/lib/areas";
import { formatShortDate, relativeTime } from "@/lib/time";
import type { AlertFeed, AnnouncementAlert, User } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useCurrentUser, useStore } from "@/store/useStore";
import { NAV_PANEL_LIST, NavPanel, NavPanelButton } from "./nav-panel";

/** The first words of an alert: is this a new announcement, or a change to one? */
const KIND = {
  new: { label: "New announcement", icon: Megaphone, chip: "bg-blue-50 text-blue-800" },
  updated: { label: "Announcement updated", icon: PencilLine, chip: "bg-amber-50 text-amber-800" },
} satisfies Record<AnnouncementAlert["kind"], unknown>;

const EMPTY = {
  off: { text: "Smart location alerts are off, so you get no alerts.", link: "Turn on alerts" },
  "no-areas": { text: "You don't follow an area yet.", link: "Choose areas" },
  "nothing-yet": { text: "No alerts yet. New announcements for your areas will appear here.", link: null },
};

function AlertRow({ alert, unread, now, onOpen }: { alert: AnnouncementAlert; unread: boolean; now: number | null; onOpen: () => void }) {
  const { announcement: a } = alert;
  const kind = KIND[alert.kind];
  const priority = PRIORITY[a.priority];
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "group w-full rounded-2xl border p-3.5 text-left transition-[background-color,border-color,box-shadow] hover:border-blue-200 hover:bg-white hover:shadow-md focus-visible:ring-3 focus-visible:ring-blue-500/40 focus-visible:outline-none",
          unread ? "border-blue-200 bg-blue-50/50" : "border-slate-100 bg-slate-50/60",
        )}
      >
        <span className="flex items-center gap-2 text-xs">
          <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-semibold", kind.chip)}>
            <kind.icon className="size-3" /> {kind.label}
          </span>
          <span className="ml-auto text-slate-500">{now ? relativeTime(alert.at, now) : formatShortDate(alert.at)}</span>
          {unread && (
            <span className="size-2 rounded-full bg-rose-500">
              <span className="sr-only">Not read yet</span>
            </span>
          )}
        </span>
        <span className="mt-2 flex items-start gap-1 text-sm leading-snug font-semibold">
          <span className="line-clamp-2 flex-1 wrap-anywhere">{a.title}</span>
          <ChevronRight className="mt-0.5 -mr-1 size-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-blue-600" />
        </span>
        <span className="mt-1.5 flex items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex shrink-0 items-center gap-1.5">
            <span className={cn("size-1.5 rounded-full", priority.dot)} /> {priority.label}
          </span>
          <span className="inline-flex min-w-0 items-center gap-1">
            <MapPin className="size-3 shrink-0" /> <span className="truncate">{areaText(a.areaIds, 2)}</span>
          </span>
        </span>
      </button>
    </li>
  );
}

/** The panel without any alert: why it is empty, and where to change that. */
function NoAlerts({ user, onLeave }: { user: User; onLeave: () => void }) {
  const { text, link } = EMPTY[whyNoAlerts(user)];
  return (
    <div className="p-8 text-center text-sm text-slate-500">
      <p>{text}</p>
      {link && (
        <Link href="/profile" onClick={onLeave} className="mt-3 inline-flex rounded-full bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">
          {link}
        </Link>
      )}
    </div>
  );
}

/**
 * The bell in the navbar: announcements about the areas this citizen follows, new ones and edited
 * ones. The server reads the alerts (src/lib/data/alerts.ts) and sends no bell to guests and admins.
 */
export function AlertsMenu({ feed }: { feed: AlertFeed }) {
  const { shown, unread, reload, markOne, markAll } = useAlerts(feed);
  const viewer = useStore((s) => s.viewer);
  const user = useCurrentUser();
  const now = useMinuteNow();
  const [open, setOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  // Next.js can keep an old page in memory. Never show the alerts of someone who is not signed in now.
  if (viewer?.role !== "public" || viewer.id !== shown.userId) return null;

  const alerts = shown.status === "ok" ? shown.alerts : [];
  const viewing = alerts.find((alert) => alert.announcement.id === openId);

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) reload();
        }}
      >
        <PopoverTrigger asChild>
          <NavPanelButton icon={Bell} label="Your alerts" count={unread.length} />
        </PopoverTrigger>
        <NavPanel>
          <PanelHeader icon={Bell} title="Your alerts" subtitle="Announcements for the areas you follow" className="p-4">
            {unread.length > 0 && (
              <button
                type="button"
                onClick={() => void markAll()}
                aria-label="Mark all as read"
                className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                <CheckCheck className="size-3.5" />
                <span>Mark all<span className="max-[359px]:hidden"> as read</span></span>
              </button>
            )}
          </PanelHeader>
          {shown.status === "failed" ? (
            <p role="status" className="m-4 flex items-start gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-100">
              <CloudOff className="mt-0.5 size-4 shrink-0" />
              Your alerts can&apos;t be loaded right now. Please try again in a minute.
            </p>
          ) : alerts.length === 0 ? (
            <NoAlerts user={user} onLeave={() => setOpen(false)} />
          ) : (
            <ol className={cn(NAV_PANEL_LIST, "space-y-2.5")}>
              {alerts.map((alert) => (
                <AlertRow
                  key={alert.announcement.id}
                  alert={alert}
                  unread={unread.includes(alert)}
                  now={now}
                  onOpen={() => {
                    setOpen(false);
                    setOpenId(alert.announcement.id);
                    void markOne(alert);
                  }}
                />
              ))}
            </ol>
          )}
        </NavPanel>
      </Popover>
      <AnnouncementDialog
        announcement={viewing?.announcement ?? null}
        updatedAt={viewing?.kind === "updated" ? viewing.at : undefined}
        onOpenChange={(o) => !o && setOpenId(null)}
      />
    </>
  );
}
