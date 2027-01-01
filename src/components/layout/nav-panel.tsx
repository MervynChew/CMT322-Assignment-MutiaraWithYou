"use client";

import type { ComponentProps } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { PopoverContent } from "@/components/ui/popover";

/** Round navbar button with a red number. Shared by the announcements button and the bell. */
export function NavPanelButton({
  icon: Icon,
  label,
  count,
  className,
  ...props
}: { icon: LucideIcon; label: string; /** How many are new. 0 shows no number. */ count: number } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={count ? `${label}, ${count} new` : label}
      className={cn(
        "relative flex size-10 shrink-0 items-center justify-center rounded-full border border-white/70 bg-white/70 text-slate-600 shadow-sm transition-[background-color,color,transform] duration-200 hover:bg-white hover:text-blue-700 active:scale-95 data-[state=open]:bg-blue-700 data-[state=open]:text-white",
        className,
      )}
      {...props}
    >
      <Icon className="size-[18px]" />
      {count > 0 && (
        <span className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white ring-2 ring-white">
          {count}
        </span>
      )}
    </button>
  );
}

/**
 * The scrolling list inside such a panel. Each row is as wide as the panel (100cqw) minus the same
 * space left and right. So a long list looks like a short one: its scroll bar (10px) sits inside the
 * space on the right and does not push the rows to the left.
 */
export const NAV_PANEL_LIST =
  "scroll-inset [scrollbar-gutter:auto] max-h-[min(65dvh,32rem)] overflow-x-hidden overflow-y-auto p-3 *:w-[calc(100cqw-1.5rem)]";

/** The panel that drops down from such a button. */
export function NavPanel({ children }: { children: React.ReactNode }) {
  return (
    <PopoverContent
      align="end"
      sideOffset={12}
      collisionPadding={12}
      className="@container z-[60] w-[min(26rem,calc(100vw-1.5rem))] gap-0 overflow-hidden rounded-3xl p-0 shadow-2xl shadow-blue-900/20 ring-slate-200"
    >
      {children}
    </PopoverContent>
  );
}
