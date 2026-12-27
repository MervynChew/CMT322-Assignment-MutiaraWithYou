"use client";

import { Check } from "lucide-react";
import { AREAS, toggleArea, type AreaChoice } from "@/lib/areas";
import { cn } from "@/lib/utils";

/**
 * The admin picks where an announcement applies: "All areas", or one or more areas.
 * Used by the shared announcement form, so the Post tab and the Announcements page both have it.
 */
export function AreaPicker({
  value,
  allowed,
  onChange,
  labelId,
  errorId,
}: {
  value: AreaChoice;
  /** When given, only these areas can be pressed (the roadblocks of the same post are there). */
  allowed?: string[];
  onChange: (value: AreaChoice) => void;
  /** The id of the label above it, so screen readers say what the group is for. */
  labelId: string;
  /** The id of the message under it, when there is one. */
  errorId?: string;
}) {
  const all = value !== null && value.length === 0;

  return (
    <div role="group" aria-labelledby={labelId} aria-describedby={errorId} className="flex flex-wrap gap-2">
      <Chip on={all} invalid={!!errorId} disabled={!!allowed} onClick={() => onChange(all ? null : [])}>
        All areas
      </Chip>
      {AREAS.map((a) => (
        <Chip key={a.id} on={!!value?.includes(a.id)} invalid={!!errorId} disabled={!!allowed && !allowed.includes(a.id)} onClick={() => onChange(toggleArea(value, a.id))}>
          {a.name}
        </Chip>
      ))}
    </div>
  );
}

function Chip({ on, invalid, disabled, onClick, children }: { on: boolean; invalid: boolean; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-blue-500/40 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40",
        on ? "border-blue-700 bg-blue-700 text-white hover:bg-blue-800" : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50",
        invalid && !on && !disabled && "border-destructive",
      )}
    >
      {on && <Check className="size-3.5" />}
      {children}
    </button>
  );
}
