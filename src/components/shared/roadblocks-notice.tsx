"use client";

import { TriangleAlert } from "lucide-react";
import type { StationFeed } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useStore } from "@/store/useStore";

/**
 * Shown only when the roadblocks could not be loaded. Without it, an empty map would look as if every
 * road were open.
 */
export function RoadblocksNotice({ className }: { className?: string }) {
  const status = useStore((s) => s.roadblocksStatus);
  if (status !== "failed") return null;
  return (
    <Notice className={className}>
      <b className="font-semibold">We couldn&apos;t load the roadblocks.</b> Some roads may be closed even though nothing shows here. Refresh the page to try again.
    </Notice>
  );
}

/**
 * Shown when the LRT line could not be loaded. Not together with the warning above: when the whole
 * database is down, one message is enough.
 */
export function LrtNotice({ feed, className }: { feed: StationFeed; className?: string }) {
  const roadblocks = useStore((s) => s.roadblocksStatus);
  if (feed.status === "ok" || roadblocks === "failed") return null;
  return (
    <Notice className={className}>
      <b className="font-semibold">We couldn&apos;t load the LRT line and its stations.</b> Refresh the page to try again.
    </Notice>
  );
}

function Notice({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <p role="alert" className={cn("flex items-start gap-2.5 rounded-2xl bg-amber-50 p-3.5 text-sm leading-snug text-amber-950 ring-1 ring-amber-200", className)}>
      <TriangleAlert aria-hidden className="mt-px size-4 shrink-0 text-amber-600" />
      <span>{children}</span>
    </p>
  );
}
