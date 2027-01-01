"use client";

import { useState } from "react";
import { Megaphone } from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { AnnouncementDialog } from "@/components/shared/announcement-dialog";
import { AnnouncementFeedList, AnnouncementsHeader, feedItems } from "@/components/modules/dashboard/announcements-sidebar";
import type { AnnouncementFeed } from "@/lib/types";
import { useStore } from "@/store/useStore";
import { NAV_PANEL_LIST, NavPanel, NavPanelButton } from "./nav-panel";

/**
 * Navbar button that drops the announcement list down from the top bar.
 * The server reads the list (src/lib/data/announcements.ts); `feed` is null while it loads.
 * Only "when did I last open this list" is kept in the browser, for the "new" badge.
 */
export function AnnouncementsMenu({ feed, className }: { feed: AnnouncementFeed | null; className?: string }) {
  const announcements = feedItems(feed);
  const seenAt = useStore((s) => s.announcementsSeenAt);
  const ready = useStore((s) => s.sessionReady);
  const markSeen = useStore((s) => s.markAnnouncementsSeen);
  const [open, setOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const unread = ready ? announcements.filter((a) => !seenAt || a.date > seenAt).length : 0;
  const viewing = announcements.find((a) => a.id === openId) ?? null;

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) markSeen();
        }}
      >
        <PopoverTrigger asChild>
          <NavPanelButton icon={Megaphone} label="Announcements" count={unread} className={className} />
        </PopoverTrigger>
        <NavPanel>
          <AnnouncementsHeader count={feed?.status === "ok" ? announcements.length : undefined} className="p-4" />
          <AnnouncementFeedList
            feed={feed}
            onOpen={(id) => {
              setOpen(false);
              setOpenId(id);
            }}
            className={NAV_PANEL_LIST}
          />
        </NavPanel>
      </Popover>
      <AnnouncementDialog announcement={viewing} onOpenChange={(o) => !o && setOpenId(null)} />
    </>
  );
}
