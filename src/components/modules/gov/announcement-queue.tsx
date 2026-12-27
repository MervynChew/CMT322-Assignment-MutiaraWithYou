"use client";

import { useLayoutEffect, useMemo } from "react";
import { toast } from "sonner";
import { ListPlus, Megaphone } from "lucide-react";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { postedRoadblocks } from "@/lib/post-match";
import { postSizeProblem } from "@/lib/validation/announcement";
import { useStore } from "@/store/useStore";
import { AnnouncementForm } from "./announcement-form";

/**
 * Post tab: the form that adds an announcement to the post. What was added shows on the receipt
 * (audit-receipt.tsx) and is published together with the roadblock changes on Post / Confirm.
 * The switch is on for every new post, as a reminder. Off: only the roadblocks are posted.
 */
export function AnnouncementQueue() {
  const pending = useStore((s) => s.pendingAnnouncements);
  const changes = useStore((s) => s.pendingChanges);
  const queueAnnouncement = useStore((s) => s.queueAnnouncement);
  const on = useStore((s) => s.needsAnnouncement);
  const setOn = useStore((s) => s.setNeedsAnnouncement);
  // Next.js keeps a page we leave in memory. This runs when the admin leaves the Post tab, so the switch
  // is on again when they come back.
  useLayoutEffect(() => () => setOn(true), [setOn]);
  // The location and dates of the announcement follow the roadblocks on the receipt.
  const roadblocks = useMemo(() => postedRoadblocks(changes), [changes]);

  return (
    <Card id="post-announcement" className="scroll-mt-24 rounded-3xl py-0 shadow-sm ring-slate-200/70">
      <CardHeader className={cn("border-blue-100 bg-linear-to-r from-blue-50 to-white pt-5", on ? "border-b" : "pb-5")}>
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="flex size-8 items-center justify-center rounded-xl bg-blue-700 text-white">
            <Megaphone className="size-4" />
          </span>
          Add announcement to this post
        </CardTitle>
        <CardAction>
          <label className="flex h-8 items-center gap-2 text-xs font-medium text-slate-600">
            {on ? "On" : "Off"}
            <Switch
              aria-label="Add announcement to this post"
              checked={on}
              onCheckedChange={(next) => {
                // An announcement on the receipt would still be posted, so it has to go first.
                if (!next && pending.length) toast("Remove the announcement from the receipt first");
                else setOn(next);
              }}
            />
          </label>
        </CardAction>
      </CardHeader>
      {/* Only hidden when off, so what the admin typed is still there when it goes on again. */}
      <CardContent className={cn("pb-5", !on && "hidden")}>
        <AnnouncementForm
          idPrefix="queue"
          submitLabel="Add to post"
          submitIcon={<ListPlus />}
          roadblocks={roadblocks}
          onSubmit={async (v) => {
            // A post goes to the server in one request: at most 5 announcements and 4 MB of PDFs.
            // Check now, so the admin never builds a post that cannot be sent.
            const tooBig = postSizeProblem([...pending, v]);
            if (tooBig) return { ok: false, ...tooBig };
            queueAnnouncement(v);
            toast.success("Announcement added to the post", { description: v.title });
          }}
        />
      </CardContent>
    </Card>
  );
}
