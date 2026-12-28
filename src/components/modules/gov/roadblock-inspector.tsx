"use client";

import { useState } from "react";
import { ArchiveRestore, Check, CircleCheck, Crosshair, History, Repeat2, Signpost, Spline, Trash2, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { AREAS } from "@/lib/mock-data";
import { FINISHED_PHASE, NOT_STARTED, phaseOf, ROADBLOCK_PHASES } from "@/lib/roadblock-phases";
import { RADIUS_MAX, RADIUS_MIN, zoneProblem } from "@/lib/blocked-zone";
import { formatDistance } from "@/lib/geo";
import { detourLabel, detourProblem } from "@/lib/detour";
import { CLOSURE_TYPES, closureTypeOf } from "@/lib/closure-type";
import { formatDate, formatPeriod, formatWindow, malaysiaDay, malaysiaDayEnd, malaysiaMidnight } from "@/lib/time";
import { DESCRIPTION_MAX, DETOUR_NOTE_MAX, ROAD_MAX, roadblockProblem } from "@/lib/validation/roadblock";
import { useMinuteNow } from "@/hooks/use-now";
import type { ArchivedRoadblock, ClosureSegment, ClosureType, Roadblock, TravelMode } from "@/lib/types";
import { ModePicker } from "@/components/shared/travel-modes";
import { effectiveModes } from "@/lib/blocked-traffic";
import { currentStatus } from "@/lib/data/roadblock-feed";
import { CLOSURE_PRESETS, type ClosurePreset } from "./closure-presets";
import type { DrawKind } from "./editor-map";

/**
 * Fields shown on the map (the pin's colour and badge, its blocked zone and
 * drawn stretches). They live on the canvas draft so the map updates as soon
 * as they change; the panel mirrors them from there.
 */
const LIVE_FIELDS = ["lat", "lng", "segments", "detourRoute", "modes", "radiusM", "closure", "status", "dailyWindow", "startDate", "endDate"] as const;

/** Docked side panel for creating / editing a roadblock on the canvas. */
export function RoadblockInspector({
  draft,
  isNew,
  takingDown,
  archived,
  onCancel,
  onSave,
  onRemove,
  onMarkDone,
  onRestore,
  onLocate,
  drawingKind,
  onDraw,
  onLocateSegment,
  onRemoveSegment,
  onToggleSegmentKind,
  onShowDetour,
  onRemoveDetour,
  onModesChange,
  minRadius,
  onRadiusChange,
  onPatch,
  className,
}: {
  draft: Roadblock;
  isNew: boolean;
  /** Queued in the receipt to come off the public map. */
  takingDown: "remove" | "done" | null;
  /** Set when this is a past roadblock (off the public map): shown read-only with Restore. */
  archived: ArchivedRoadblock | null;
  onCancel: () => void;
  onSave: (rb: Roadblock) => void;
  onRemove: (rb: Roadblock) => void;
  /** Completed works: take the roadblock off the public map (kept under Past roadblocks). */
  onMarkDone: (rb: Roadblock) => void;
  onRestore: (rb: Roadblock) => void;
  onLocate: (rb: Roadblock) => void;
  /** What is being drawn on the canvas, if anything: a closed stretch or the detour. */
  drawingKind: DrawKind | null;
  onDraw: (kind: DrawKind) => void;
  onLocateSegment: (seg: ClosureSegment) => void;
  onRemoveSegment: (id: string) => void;
  onToggleSegmentKind: (id: string) => void;
  /** Fits the map to the closure and its detour. */
  onShowDetour: () => void;
  onRemoveDetour: () => void;
  /** Who is blocked lives on the canvas draft, with the drawn stretches that follow it. */
  onModesChange: (modes: TravelMode[]) => void;
  /** The smallest circle that covers the closed roads and the detour. The slider stops here. */
  minRadius: number;
  /** The blocked zone is drawn on the canvas, so it lives on the canvas draft too. */
  onRadiusChange: (radiusM: number) => void;
  /** Updates fields that show on the map (closure type, status, hours, dates) on the canvas draft. */
  onPatch: (patch: Partial<Roadblock>) => void;
  className?: string;
}) {
  const [form, setForm] = useState<Roadblock>(draft);
  const [error, setError] = useState<string | null>(null);
  const [prevDraft, setPrevDraft] = useState(draft);
  // Reset when another pin is opened; for the same pin, pick up everything that
  // lives on the canvas (see LIVE_FIELDS) without losing typed text.
  if (draft !== prevDraft) {
    setPrevDraft(draft);
    if (draft.id === prevDraft.id) {
      const live = Object.fromEntries(LIVE_FIELDS.map((k) => [k, draft[k]])) as Partial<Roadblock>;
      setForm({ ...form, ...live, road: form.road || draft.road });
    } else {
      setForm(draft);
    }
    setError(null);
  }
  const segments = form.segments ?? [];
  const detourRoute = form.detourRoute;
  /** Shown under the detour, and stops Save, e.g. after a full block was drawn on the detour's road. */
  const detourIssue = zoneProblem(form) ?? detourProblem(form);
  const derivedClosure: ClosureType | null = segments.length ? (segments.some((x) => x.kind === "full") ? "full" : "partial") : null;
  const type = closureTypeOf(form);

  const set = <K extends keyof Roadblock>(k: K, v: Roadblock[K]) => setForm((f) => ({ ...f, [k]: v }));
  const now = useMinuteNow();

  /** The phase decides whether the works are completed, so the pin's colour follows it. */
  function choosePhase(i: number) {
    set("phaseIndex", i);
    if (i === FINISHED_PHASE && form.status !== "completed") onPatch({ status: "completed" });
    else if (i !== FINISHED_PHASE && form.status === "completed") {
      onPatch({ status: currentStatus({ ...form, status: "active" }, Date.now()).status });
    }
  }
  /** The start date decides whether the closure is upcoming or active, like on the public pages. */
  function changeStart(startDate: string) {
    onPatch({ startDate, status: currentStatus({ ...form, startDate }, Date.now()).status });
  }
  /** Reopened works whose end date has passed show as overdue on the map. */
  const pastEnd = now !== null && form.status !== "completed" && new Date(form.endDate).getTime() < now;

  /** Picking a closure type updates the pin on the map straight away, and brings drawn stretches in line. */
  function chooseType(p: ClosurePreset) {
    const now = new Date();
    let next = p.id === "scheduled" ? p.apply(form, now) : p.apply(form, new Date(form.startDate));
    // Leaving "Upcoming": an active closure starts today, not next week.
    if (p.id !== "scheduled" && form.status === "scheduled" && new Date(next.startDate) > now) {
      next = { ...next, startDate: now.toISOString() };
    }
    const patch: Partial<Roadblock> = {
      closure: next.closure,
      status: next.status,
      dailyWindow: next.dailyWindow,
      startDate: next.startDate,
      endDate: next.endDate,
    };
    if (p.id !== "scheduled" && segments.some((s) => s.kind !== next.closure)) {
      patch.segments = segments.map((s) => ({ ...s, kind: next.closure }));
    }
    // Picking a closure type reopens completed works, so they go back to the last working phase.
    if (form.phaseIndex === FINISHED_PHASE) set("phaseIndex", FINISHED_PHASE - 1);
    onPatch(patch);
  }

  /**
   * The form as a roadblock, or null (with the error shown) when it isn't valid yet.
   * The server uses the same rules when this is posted (src/lib/validation/roadblock.ts).
   */
  function validated(): Roadblock | null {
    // With drawn segments, the overall closure follows them (any full block makes it full).
    const rb = { ...form, road: form.road.trim(), closure: derivedClosure ?? form.closure };
    const problem = roadblockProblem(rb);
    setError(problem);
    return problem ? null : rb;
  }

  function save() {
    const rb = validated();
    if (rb) onSave(rb);
  }

  function markDone() {
    const rb = validated();
    if (rb) onMarkDone({ ...rb, status: "completed", phaseIndex: FINISHED_PHASE });
  }

  /** The start date is still to come, so there is no phase to pick yet. */
  const notStarted = phaseOf(form) < 0;
  /** Only when the phase is "Finished" can the admin mark the roadblock as done. */
  const canMarkDone = !isNew && !takingDown && !archived && !notStarted && form.phaseIndex === FINISHED_PHASE;

  const sel = "h-9 w-full rounded-xl data-[size=default]:h-9";

  return (
    <div className={cn("flex h-full flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl", className)}>
      <header className="flex items-start gap-3 border-b border-slate-100 p-4">
        <span aria-hidden className="mt-1 size-3 shrink-0 rounded-full ring-4 ring-slate-100" style={{ background: archived ? "#94a3b8" : CLOSURE_TYPES[type].color }} />
        <div className="min-w-0 flex-1">
          <p className={cn("text-xs font-semibold tracking-wider uppercase", archived ? "text-slate-500" : "text-blue-700")}>
            {archived ? "Past roadblock" : isNew ? "New roadblock" : "Edit roadblock"}
          </p>
          <h3 className="truncate font-semibold">{form.road || "Untitled roadblock"}</h3>
        </div>
        <Button variant="ghost" size="icon-sm" className="rounded-full" onClick={() => onLocate(form)} aria-label="Zoom to pin">
          <Crosshair />
        </Button>
        <Button variant="ghost" size="icon-sm" className="rounded-full" onClick={onCancel} aria-label="Close inspector">
          <X />
        </Button>
      </header>

      {archived ? (
        <PastSummary archived={archived} />
      ) : takingDown ? (
        <div className="flex-1 p-5 text-sm leading-relaxed text-slate-600">
          {takingDown === "done" ? "Marked as done when you post." : "Removed when you post."} Undo it on the receipt to edit it again.
        </div>
      ) : (
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div>
            <Label id="ins-type-label" className="mb-1.5 text-xs text-slate-500">
              Closure type
            </Label>
            <div role="radiogroup" aria-labelledby="ins-type-label" className="grid grid-cols-2 gap-1.5">
              {CLOSURE_PRESETS.map((p) => {
                const on = type === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => !on && chooseType(p)}
                    className={cn(
                      "relative flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition-[background-color,border-color,box-shadow]",
                      on
                        ? "border-blue-600 bg-blue-50 font-semibold text-blue-950 shadow-sm ring-2 ring-blue-600"
                        : "border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50",
                    )}
                  >
                    <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-lg text-white", p.swatch)}>
                      <p.icon className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1 font-medium">{p.label}</span>
                    {on && (
                      <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white">
                        <Check className="size-3" strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 p-3">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs text-slate-500">Drawn on the road</Label>
              <span className="text-xs text-slate-400">
                {segments.length
                  ? `${segments.length} stretch${segments.length === 1 ? "" : "es"} · ${formatDistance(segments.reduce((n, x) => n + x.lengthM, 0))}`
                  : "Nothing drawn"}
              </span>
            </div>
            {segments.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {segments.map((seg) => (
                  <li key={seg.id} className="rounded-xl bg-slate-50 p-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className={cn(
                          "h-1.5 w-6 shrink-0 rounded-full",
                          seg.kind === "full" ? "bg-red-600" : "bg-[repeating-linear-gradient(90deg,#f59e0b_0_6px,transparent_6px_9px)]",
                        )}
                      />
                      <button type="button" onClick={() => onLocateSegment(seg)} className="min-w-0 flex-1 text-left hover:text-blue-700" title="Show on map">
                        <span className="block truncate font-medium">{seg.road}</span>
                        <span className="text-slate-500">
                          {seg.kind === "full" ? "Full block" : "Partial block"} · {formatDistance(seg.lengthM)}
                        </span>
                      </button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="rounded-full"
                        aria-label={`Change ${seg.road} to ${seg.kind === "full" ? "partial" : "full"} block`}
                        title={`Switch to ${seg.kind === "full" ? "partial" : "full"} block`}
                        onClick={() => onToggleSegmentKind(seg.id)}
                      >
                        <Repeat2 />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="rounded-full hover:text-destructive"
                        aria-label={`Delete the stretch on ${seg.road}`}
                        onClick={() => onRemoveSegment(seg.id)}
                      >
                        <X />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {(["full", "partial"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => onDraw(kind)}
                  aria-pressed={drawingKind === kind}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-xs font-medium transition",
                    drawingKind === kind
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-dashed border-slate-300 text-slate-700 hover:border-slate-400 hover:bg-slate-50",
                  )}
                >
                  <Spline className={cn("size-3.5", drawingKind === kind ? "text-white" : kind === "full" ? "text-red-600" : "text-amber-500")} />
                  {drawingKind === kind ? "Drawing…" : `Draw ${kind} block`}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 p-3">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs text-slate-500">Detour</Label>
              <span className="text-xs text-slate-400">{detourRoute ? formatDistance(detourRoute.lengthM) : "Not drawn"}</span>
            </div>
            {detourRoute && (
              <div className="mt-2 flex items-center gap-2 rounded-xl bg-emerald-50 p-2 text-xs">
                <span aria-hidden className="h-1.5 w-6 shrink-0 rounded-full bg-emerald-600" />
                <button type="button" onClick={onShowDetour} className="min-w-0 flex-1 text-left hover:text-blue-700" title="Show on map">
                  <span className="block truncate font-medium text-emerald-950">{detourLabel(detourRoute.roads)}</span>
                  <span className="text-emerald-800">Way round · {formatDistance(detourRoute.lengthM)}</span>
                </button>
                <Button variant="ghost" size="icon-xs" className="rounded-full hover:text-destructive" aria-label="Delete the detour" onClick={onRemoveDetour}>
                  <X />
                </Button>
              </div>
            )}
            {detourIssue && (
              <p className="mt-2 flex gap-1.5 rounded-xl bg-amber-50 p-2 text-xs leading-snug text-amber-950 ring-1 ring-amber-200">
                <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-amber-600" />
                {detourIssue}
              </p>
            )}
            <button
              type="button"
              onClick={() => onDraw("detour")}
              aria-pressed={drawingKind === "detour"}
              className={cn(
                "mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-xs font-medium transition",
                drawingKind === "detour"
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-dashed border-slate-300 text-slate-700 hover:border-slate-400 hover:bg-slate-50",
              )}
            >
              <Signpost className={cn("size-3.5", drawingKind === "detour" ? "text-white" : "text-emerald-600")} />
              {drawingKind === "detour" ? "Drawing…" : detourRoute ? "Redraw detour" : "Draw detour"}
            </button>
            <div className="mt-3 grid gap-1.5">
              <Label htmlFor="ins-detour" className="text-xs text-slate-500">
                Detour note (optional)
              </Label>
              <Input
                id="ins-detour"
                maxLength={DETOUR_NOTE_MAX}
                value={form.detour}
                onChange={(e) => set("detour", e.target.value)}
                placeholder="e.g. Expect delays at peak hours"
                className="h-9 rounded-xl"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 p-3">
            <Label className="mb-2 text-xs text-slate-500">Who is blocked?</Label>
            {/* The only place to choose this: every drawn stretch follows it (see src/lib/blocked-traffic.ts). */}
            <ModePicker value={effectiveModes(form)} onChange={onModesChange} label="Who the roadblock blocks" />
          </div>

          <div className={cn("rounded-2xl border border-slate-200 p-3", segments.length > 0 && "bg-slate-50/60")}>
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="ins-radius" className="text-xs text-slate-500">
                Blocked zone radius
              </Label>
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-800 tabular-nums">{formatDistance(form.radiusM)}</span>
            </div>
            <input
              id="ins-radius"
              type="range"
              min={RADIUS_MIN}
              max={RADIUS_MAX}
              step={10}
              value={form.radiusM}
              onChange={(e) => onRadiusChange(Math.max(minRadius, Number(e.target.value)))}
              aria-describedby="ins-radius-hint"
              className="mt-2 w-full accent-blue-700"
            />
            {minRadius > RADIUS_MIN && form.radiusM === minRadius && (
              <p id="ins-radius-hint" className="mt-1 text-xs leading-snug text-slate-500">This is the smallest size that still covers the drawn lines.</p>
            )}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="ins-road" className="text-xs text-slate-500">Road name</Label>
            <Input id="ins-road" autoFocus={isNew} maxLength={ROAD_MAX} value={form.road} onChange={(e) => set("road", e.target.value)} placeholder="e.g. Jalan Tun Razak" className="h-9 rounded-xl" />
          </div>

          <div className="grid gap-1.5">
            <Label className="text-xs text-slate-500">Area</Label>
            <Select value={form.areaId} onValueChange={(v) => set("areaId", v)}>
              <SelectTrigger className={sel}><SelectValue /></SelectTrigger>
              <SelectContent position="popper" className="z-[1300]">
                {AREAS.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {/* Only an upcoming closure without drawn stretches needs this: every other type already says it. */}
          {type === "scheduled" && !derivedClosure && (
            <div className="grid gap-1.5">
              <Label className="text-xs text-slate-500">Closure extent</Label>
              <ToggleGroup
                type="single"
                variant="outline"
                value={form.closure}
                onValueChange={(v) => v && onPatch({ closure: v as Roadblock["closure"] })}
                className="w-full"
              >
                <ToggleGroupItem value="partial" className="flex-1 data-[state=on]:bg-amber-100 data-[state=on]:text-amber-900">Partial</ToggleGroupItem>
                <ToggleGroupItem value="full" className="flex-1 data-[state=on]:bg-red-100 data-[state=on]:text-red-800">Full</ToggleGroupItem>
              </ToggleGroup>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="ins-start" className="text-xs text-slate-500">Start date</Label>
              <Input id="ins-start" type="date" value={malaysiaDay(form.startDate)} onChange={(e) => e.target.value && changeStart(malaysiaMidnight(e.target.value))} className="h-9 rounded-xl" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ins-end" className="text-xs text-slate-500">End date</Label>
              <Input id="ins-end" type="date" value={malaysiaDay(form.endDate)} onChange={(e) => e.target.value && onPatch({ endDate: malaysiaDayEnd(e.target.value) })} className={cn("h-9 rounded-xl", pastEnd && "border-rose-300 ring-2 ring-rose-100")} />
            </div>
          </div>
          {pastEnd && (
            <p className="-mt-2 flex items-start gap-2 text-xs leading-snug text-rose-700">
              <span aria-hidden className="mt-1 size-2 shrink-0 rounded-full bg-rose-600" />
              <span>The end date has passed, so the map shows this as overdue. Set a new end date if the road is still closed.</span>
            </p>
          )}

          <div className="rounded-2xl bg-slate-50 p-3">
            <label className="flex items-center justify-between gap-3 text-xs font-medium">
              Time-specific (daily hours)
              <Switch checked={!!form.dailyWindow} onCheckedChange={(v) => onPatch({ dailyWindow: v ? { start: "08:00", end: "17:00" } : undefined })} />
            </label>
            {form.dailyWindow && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div className="grid gap-1">
                  <Label htmlFor="ins-open" className="text-xs text-slate-500">Closes at</Label>
                  <Input id="ins-open" type="time" value={form.dailyWindow.start} onChange={(e) => e.target.value && onPatch({ dailyWindow: { ...form.dailyWindow!, start: e.target.value } })} className="h-9 rounded-xl bg-white" />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="ins-close" className="text-xs text-slate-500">Reopens at</Label>
                  <Input id="ins-close" type="time" value={form.dailyWindow.end} onChange={(e) => e.target.value && onPatch({ dailyWindow: { ...form.dailyWindow!, end: e.target.value } })} className="h-9 rounded-xl bg-white" />
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="ins-phase" className="text-xs text-slate-500">Construction phase</Label>
            <Select value={notStarted ? "" : String(form.phaseIndex)} onValueChange={(v) => choosePhase(Number(v))} disabled={notStarted}>
              <SelectTrigger id="ins-phase" className={sel}><SelectValue placeholder={NOT_STARTED} /></SelectTrigger>
              <SelectContent position="popper" className="z-[1300]">
                {ROADBLOCK_PHASES.map((p, i) => <SelectItem key={p} value={String(i)}>{i + 1}. {p}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="ins-desc" className="text-xs text-slate-500">Description</Label>
            <Textarea id="ins-desc" rows={2} maxLength={DESCRIPTION_MAX} placeholder="Why is the road closed? For example: bored pile works" value={form.description} onChange={(e) => set("description", e.target.value)} className="rounded-xl" />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      )}

      {!takingDown && (
        <footer className="space-y-2.5 border-t border-slate-100 p-3">
          {canMarkDone && (
            <div className="rounded-2xl bg-teal-50 p-2.5 ring-1 ring-teal-100">
              <p className="flex items-start gap-2 px-0.5 text-xs leading-snug text-teal-950">
                <CircleCheck aria-hidden className="mt-px size-3.5 shrink-0 text-teal-600" />
                <span>
                  <b className="font-semibold">The work is finished.</b> Mark it as done to take it off the public map.
                </span>
              </p>
              <Button size="sm" className="mt-2 h-9 w-full rounded-full bg-teal-600 hover:bg-teal-700" onClick={markDone}>
                <CircleCheck /> Mark as done
              </Button>
            </div>
          )}
          <div className="flex items-center gap-2">
            {!isNew && !archived && (
              <Button variant="destructive" size="sm" className="rounded-full" onClick={() => onRemove(form)}>
                <Trash2 /> Remove
              </Button>
            )}
            <div className="ml-auto flex gap-2">
              {archived ? (
                <Button size="sm" className="rounded-full bg-blue-700 hover:bg-blue-800" onClick={() => onRestore(archived.roadblock)}>
                  <ArchiveRestore /> Restore
                </Button>
              ) : (
                <Button size="sm" className="rounded-full bg-blue-700 hover:bg-blue-800" onClick={save}>
                  {isNew ? "Add to receipt" : "Queue changes"}
                </Button>
              )}
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}

/** Read-only view of a past roadblock: why it came off the map, and what it was. */
export function PastSummary({ archived }: { archived: ArchivedRoadblock }) {
  const rb = archived.roadblock;
  const type = closureTypeOf(rb);
  const segs = rb.segments ?? [];
  const rows: [string, string][] = [
    ["Area", AREAS.find((a) => a.id === rb.areaId)?.name ?? "—"],
    ["Closure", `${CLOSURE_TYPES[type].label}${rb.dailyWindow ? ` · ${formatWindow(rb.dailyWindow)}` : ""}`],
    ["Period", formatPeriod(rb.startDate, rb.endDate)],
    ["Status", rb.status === "completed" ? "Completed" : rb.status === "scheduled" ? "Scheduled" : "Active"],
    ["Drawn", segs.length ? `${segs.length} stretch${segs.length === 1 ? "" : "es"} · ${formatDistance(segs.reduce((n, x) => n + x.lengthM, 0))}` : "Pin only"],
  ];
  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-4">
      <div className="rounded-2xl bg-slate-100 p-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <History aria-hidden className="size-4 text-slate-500" />
          {archived.reason === "done" ? "Marked as done" : "Removed"} on {formatDate(archived.at)}
        </p>
        <p className="mt-1 text-xs leading-snug text-slate-600">
          By {archived.by}
        </p>
      </div>
      <dl className="divide-y divide-slate-100 rounded-2xl border border-slate-200 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex gap-3 px-3 py-2">
            <dt className="w-16 shrink-0 text-xs text-slate-500">{label}</dt>
            <dd className="min-w-0 flex-1 text-slate-800">{value}</dd>
          </div>
        ))}
      </dl>
      {rb.description && <p className="text-sm leading-relaxed text-slate-600">{rb.description}</p>}
    </div>
  );
}
