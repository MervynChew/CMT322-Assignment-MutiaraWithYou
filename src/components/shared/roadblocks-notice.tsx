"use client";

import { TriangleAlert } from "lucide-react";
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
    <p role="alert" className={cn("flex items-start gap-2.5 rounded-2xl bg-amber-50 p-3.5 text-sm leading-snug text-amber-950 ring-1 ring-amber-200", className)}>
      <TriangleAlert aria-hidden className="mt-px size-4 shrink-0 text-amber-600" />
      <span>
        <b className="font-semibold">We couldn&apos;t load the roadblocks.</b> Some roads may be closed even though nothing shows here. Refresh the page to try again.
      </span>
    </p>
  );
}
