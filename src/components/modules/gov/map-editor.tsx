"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useReducer, useState } from "react";
import { toast } from "sonner";
import {
  Check,
  Eye,
  EyeOff,
  Layers,
  LoaderCircle,
  Maximize2,
  Minimize2,
  MousePointer2,
  Navigation,
  ReceiptText,
  Signpost,
  Spline,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { AREAS } from "@/lib/mock-data";
import { drawnReach, fitRadius, RADIUS_MAX, smallestRadius, zoneProblem } from "@/lib/blocked-zone";
import { formatDistance, haversine } from "@/lib/geo";
import { CLOSURE_TYPES, syncClosure, type ClosureTypeId } from "@/lib/closure-type";
import { compactPath, dominantRoad, MAX_SEGMENT_M, type RoadPiece } from "@/lib/road-snap";
import { snapRoadPoint, traceRoadPiece } from "@/lib/actions/road";
import {
  detourFocusPoints,
  detourLabel,
  detourLengthProblem,
  detourRoadNames,
  usesClosedRoad,
} from "@/lib/detour";
import { blockTraffic, effectiveModes } from "@/lib/blocked-traffic";
import type { ArchivedRoadblock, ClosureSegment, DetourRoute, LatLng, PendingChange, Roadblock, StationFeed } from "@/lib/types";
import { useMinuteNow } from "@/hooks/use-now";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { applyPending, newRoadblockId, newSegmentId, takesDown, useStore } from "@/store/useStore";
import type { MapFocus } from "@/components/modules/map/base-layers";
import type { DrawKind, DrawPreview, EditorLayers, RejectFlash } from "./editor-map";
import { AuditReceipt } from "./audit-receipt";
import { AnnouncementQueue } from "./announcement-queue";
import { PastRoadblocks } from "./past-roadblocks";
import { blankRoadblock, CLOSURE_PRESETS, type ClosurePreset } from "./closure-presets";
import { RoadblockInspector } from "./roadblock-inspector";
import { LrtNotice, RoadblocksNotice } from "@/components/shared/roadblocks-notice";

const EditorMap = dynamic(() => import("./editor-map"), {
  ssr: false,
  loading: () => <Skeleton className="size-full rounded-none" />,
});

type Tool = "select" | ClosurePreset["id"];

/** A click moves onto the middle of the road, which can be this far past the circle. Then the circle grows a little. */
const SNAP_SLACK_M = 12;

const widened = (rb: Roadblock) =>
  toast(`Blocked zone widened to ${formatDistance(rb.radiusM)}`, { description: "So it covers the closed roads and the detour." });

/**
 * Drawing state: the clicked points, and one road piece (the road as it really runs) between each
 * point and the next, so `legs[i]` joins `points[i]` to `points[i + 1]`. Also the road under the
 * first point (for "via A → B" and the stretch's name).
 */
type Drawing = DrawPreview & { firstRoad: string; legs: RoadPiece[] };

/** The whole line so far: the road pieces joined end to end. Each piece starts where the last one ended. */
function drawnPath(points: LatLng[], legs: RoadPiece[]): LatLng[] {
  if (!legs.length) return points.slice(0, 1);
  return legs.flatMap((leg, i) => (i === 0 ? leg.path : leg.path.slice(1)));
}

/** The road names along the line, in order. */
function drawnRoads(d: Drawing): string[] {
  return [d.firstRoad, ...d.legs.flatMap((leg) => leg.roads)];
}

/** The length along the road, not in a straight line. */
function drawnLength(d: Drawing): number {
  return d.legs.reduce((sum, leg) => sum + leg.lengthM, 0);
}

const DRAW_LOOK: Record<DrawKind, { swatch: string; icon: typeof Spline }> = {
  full: { swatch: "bg-red-600", icon: Spline },
  partial: { swatch: "bg-amber-500", icon: Spline },
  detour: { swatch: "bg-emerald-600", icon: Signpost },
};

/** Takes the room of the canvas while the server reads the LRT line. */
export function MapEditorSkeleton() {
  return <Skeleton className="h-[620px] rounded-3xl lg:h-[calc(100vh-8rem)]" />;
}

/** `stationFeed` is the LRT line, read on the server (src/app/admin/post/page.tsx). */
export function MapEditor({ stationFeed }: { stationFeed: StationFeed }) {
  const roadblocks = useStore((s) => s.roadblocks);
  const archive = useStore((s) => s.archive);
  const pending = useStore((s) => s.pendingChanges);
  const queueChange = useStore((s) => s.queueChange);
  const now = useMinuteNow();
  const draftMap = useMemo(() => applyPending(roadblocks, pending), [roadblocks, pending]);

  const [enlarged, setEnlarged] = useState(false);
  const [tool, setTool] = useState<Tool>("select");
  // Completed works stay on the public map until they're marked as done, so show them here too.
  const [layers, setLayers] = useState<EditorLayers>({ line: true, stations: true, completed: true, past: false });
  const [draft, setDraft] = useState<Roadblock | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [showReceipt, setShowReceipt] = useState(true);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [reject, setReject] = useState<RejectFlash | null>(null);
  const [, forceRender] = useReducer((n: number) => n + 1, 0);

  const preset = CLOSURE_PRESETS.find((p) => p.id === tool);
  const draftChange = draft ? pending.find((c) => c.roadblock.id === draft.id) : undefined;
  /** The open roadblock is queued to come off the public map. */
  const takingDown = draftChange?.kind === "remove" || draftChange?.kind === "done" ? draftChange.kind : null;
  /** The open roadblock is a past one (and not queued to come back): read-only, with Restore. */
  const openPast = draft && draftChange?.kind !== "restore" ? (archive.find((a) => a.roadblock.id === draft.id) ?? null) : null;

  // The pin being edited is drawn from the inspector draft, so moving it or
  // drawing segments shows immediately and Cancel puts everything back.
  const canvasPins = useMemo(() => {
    if (!draft || takingDown || openPast) return draftMap;
    return draftMap.some((r) => r.id === draft.id)
      ? draftMap.map((r) => (r.id === draft.id ? draft : r))
      : [...draftMap, draft];
  }, [draftMap, draft, takingDown, openPast]);

  // Clear the "not on a road" marker shortly after it appears.
  useEffect(() => {
    if (!reject) return;
    const t = setTimeout(() => setReject(null), 1600);
    return () => clearTimeout(t);
  }, [reject]);

  // Keyboard: Enter finishes a drawing, Backspace undoes a point, Esc steps back out.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]");
      if (drawing && !typing) {
        if (e.key === "Enter") {
          e.preventDefault();
          finishDraw();
          return;
        }
        if (e.key === "Backspace" || (e.key === "z" && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          undoPoint();
          return;
        }
      }
      if (e.key !== "Escape") return;
      if (drawing) setDrawing(null);
      else if (tool !== "select") setTool("select");
      else if (enlarged && !draft) setEnlarged(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Lock page scroll while the canvas is full screen.
  useEffect(() => {
    if (!enlarged) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [enlarged]);

  function flyTo(at: LatLng, zoom = 17) {
    setFocus({ kind: "point", at, zoom, key: `${at.lat},${at.lng},${Date.now()}` });
  }

  function handleMapClick(at: LatLng) {
    if (drawing) {
      void addDrawPoint(at);
      return;
    }
    if (!preset) return;
    const base = blankRoadblock(newRoadblockId(), at, new Date());
    setIsNew(true);
    setDraft(preset.apply(base, new Date()));
    setTool("select");
  }

  function openRoadblock(rb: Roadblock, fresh: boolean) {
    setIsNew(fresh);
    // Start from what the public sees. In an older roadblock a drawn stretch could have its own setting,
    // and the detour could go outside the circle.
    const change = pending.find((c) => c.roadblock.id === rb.id);
    const viewOnly = change ? takesDown(change) : archive.some((a) => a.roadblock.id === rb.id);
    const fitted = viewOnly ? rb : fitRadius(rb);
    // Lines more than 1 km away can't be covered. Then the form says what to do.
    if (fitted !== rb && !zoneProblem(fitted)) widened(fitted);
    setDraft({ ...fitted, modes: effectiveModes(rb) });
    setDrawing(null);
  }

  function closeInspector() {
    setDraft(null);
    setDrawing(null);
  }

  /**
   * If a roadblock that was just posted is still open here, close it. The open form is an old copy
   * now, and a new roadblock got its real id from the database: saving it again would add it twice.
   */
  const closeIfPosted = useStableCallback((ids: string[]) => {
    if (draft && ids.includes(draft.id)) closeInspector();
  });

  /** A pin was clicked: open it and zoom in on it. (Not called while drawing, so the map stays still then.) */
  function handleSelect(id: string) {
    if (draft?.id === id) return revealOnMap(draft, "pin", true);
    const rb =
      draftMap.find((r) => r.id === id) ??
      pending.find((c) => c.roadblock.id === id)?.roadblock ??
      archive.find((a) => a.roadblock.id === id)?.roadblock;
    if (!rb) return;
    openRoadblock(rb, pending.some((c) => c.kind === "add" && c.roadblock.id === id));
    revealOnMap(rb, "pin", true);
  }

  /** Zooms to a roadblock, its drawn stretches and its detour. */
  function revealOnMap(rb: Roadblock, key: string, zoomInOnly = false) {
    setFocus({
      kind: "bounds",
      points: [rb, ...(rb.segments?.flatMap((s) => s.path) ?? []), ...(rb.detourRoute?.path ?? [])],
      key: `${key}-${rb.id}-${Date.now()}`,
      maxZoom: 17,
      zoomInOnly,
      // On a phone the form covers the whole map, so there is no free side to aim for.
      padBottomRight: window.innerWidth < 640 ? [40, 40] : undefined,
    });
  }

  /** Receipt line clicked → highlight that roadblock (and its drawn segments) on the canvas. */
  function handleReceiptSelect(change: PendingChange) {
    const rb = takesDown(change) ? change.roadblock : (draftMap.find((r) => r.id === change.roadblock.id) ?? change.roadblock);
    openRoadblock(rb, change.kind === "add");
    revealOnMap(rb, "rcpt");
  }

  /** "Show on map" in Past roadblocks: turn the layer on and open it. */
  function showPast(past: ArchivedRoadblock) {
    const restoring = pending.find((c) => c.kind === "restore" && c.roadblock.id === past.roadblock.id);
    setLayers((l) => ({ ...l, past: true }));
    openRoadblock(restoring?.roadblock ?? past.roadblock, false);
    revealOnMap(past.roadblock, "past");
    // On phones the map sits above the list.
    if (window.innerWidth < 1024) document.querySelector(".mu-editor-canvas")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /**
   * Moving a pin keeps its closed roads and its detour inside the blocked zone: the radius
   * grows to cover them, and a move that would need more than the limit is undone.
   */
  function movedWithinZone(rb: Roadblock, at: LatLng): Roadblock | null {
    const moved = fitRadius({ ...rb, ...at });
    const problem = zoneProblem(moved);
    if (problem) {
      toast.error("The pin is too far from its drawn lines", { description: problem });
      return null;
    }
    if (moved.radiusM > rb.radiusM) widened(moved);
    return moved;
  }

  function handleMove(id: string, at: LatLng) {
    // The pin open in the inspector belongs to that edit; it's saved with "Add to receipt" / "Queue changes".
    if (draft?.id === id) {
      const next = movedWithinZone(draft, at);
      // A refused move re-renders the pin at its old position.
      setDraft(next ?? { ...draft });
      return;
    }
    const rb = draftMap.find((r) => r.id === id);
    if (!rb) return;
    const next = movedWithinZone(rb, at);
    if (!next) {
      // Re-render so the dragged pin snaps back to where it was.
      forceRender();
      return;
    }
    queueChange({ kind: roadblocks.some((r) => r.id === id) ? "edit" : "add", roadblock: next });
    toast(`Moved ${rb.road || "pin"}`, { description: "Queued in the audit trail." });
  }

  /**
   * Full screen is for placing and drawing. Posting happens on the full receipt,
   * next to the announcement form.
   */
  function reviewReceipt() {
    setDrawing(null);
    setEnlarged(false);
    // Wait for the page to return to its normal layout, then bring the receipt into view.
    setTimeout(() => {
      document.getElementById("post-receipt")?.scrollIntoView({ behavior: "smooth", block: "start" });
      const { needsAnnouncement, pendingAnnouncements } = useStore.getState();
      if (needsAnnouncement && !pendingAnnouncements.length) toast("Add an announcement, or switch it off if it is not needed");
    }, 350);
  }

  /* ---------- Drawing closure segments ---------- */

  function startDraw(kind: DrawKind) {
    setTool("select");
    // The map stays exactly where the admin put it: drawing never zooms or moves the map.
    setDrawing({ kind, points: [], path: [], busy: false, firstRoad: "", legs: [] });
  }

  function rejectAt(at: LatLng, message: string) {
    setReject({ at, key: Date.now() });
    toast.error(message);
  }

  /** Refuses a point outside the roadblock's blocked zone, offering to widen the zone when that's possible. */
  function rejectOutside(at: LatLng, distance: number, what = "That point") {
    setReject({ at, key: Date.now() });
    const needed = Math.min(RADIUS_MAX, Math.ceil((distance + 15) / 10) * 10);
    if (distance > RADIUS_MAX) {
      toast.error(`${what} is outside this roadblock's blocked zone`, {
        description: `It's ${formatDistance(distance)} from the pin, beyond the ${formatDistance(RADIUS_MAX)} limit. Draw closer to the pin${drawing?.kind === "detour" ? "" : ", or add a separate roadblock there"}.`,
      });
      return;
    }
    toast.error(`${what} is outside this roadblock's blocked zone`, {
      description: `Draw inside the blue circle (${formatDistance(draft?.radiusM ?? 0)}), or make the radius bigger first.`,
      action: {
        label: `Make it ${formatDistance(needed)}`,
        // The message can still be there after another roadblock was opened, or after the circle grew more.
        onClick: () => setDraft((d) => (d && d.id === draft?.id && d.radiusM < needed ? { ...d, radiusM: needed } : d)),
      },
    });
  }

  /**
   * Adds one clicked point to the drawing (a closed stretch or the detour). Two checks on our server:
   *  1. The click must be on a road, not on a building or open land. It moves onto the middle of the road.
   *  2. The line from the last point follows that road, with its bends, so it never crosses buildings.
   *     If the road does not go directly from the last point to this one, the click is refused and
   *     the admin clicks the turn in between. So the admin decides the way, and the line stays on the road.
   */
  async function addDrawPoint(at: LatLng) {
    if (!drawing || drawing.busy || !draft) return;
    const current = drawing;
    const detour = current.kind === "detour";
    // A closed road and a detour must both stay inside the blocked zone (the blue circle).
    const limitM = Math.min(RADIUS_MAX, draft.radiusM + SNAP_SLACK_M);
    const allowed = (p: LatLng) => haversine(p, draft) <= limitM;
    const clickDist = haversine(at, draft);
    if (clickDist > draft.radiusM) return rejectOutside(at, clickDist);
    /** Grows the circle over a new piece of line. Our server takes a moment, so another roadblock can be open by now. */
    const cover = (path: LatLng[]) => setDraft((d) => (d?.id === draft.id ? fitRadius(d, path) : d));
    setDrawing({ ...current, busy: true });
    /** Stops here: the point is refused with a message, and the drawing is unchanged. */
    const refuse = (message: string) => {
      setDrawing((d) => d && { ...d, busy: false });
      rejectAt(at, message);
    };
    try {
      // 1. Is the click on a road? Our server asks the road map service.
      const snapped = await snapRoadPoint(at);
      if (!snapped.ok) return refuse(snapped.message);
      const snap = snapped.value;
      // Moving the click onto the middle of the road can take it just outside the allowed area.
      if (!allowed(snap.point)) {
        setDrawing((d) => d && { ...d, busy: false });
        return rejectOutside(snap.point, haversine(snap.point, draft), "The nearest road");
      }
      const last = current.points[current.points.length - 1];
      if (!last) {
        setDrawing((d) => d && { ...d, busy: false, points: [snap.point], path: [snap.point], firstRoad: snap.road });
        cover([snap.point]);
        return;
      }
      // A second click on the same spot adds nothing.
      if (haversine(last, snap.point) < 3) {
        setDrawing((d) => d && { ...d, busy: false });
        return;
      }
      // 2. How does the road run from the last point to this one? Refused if it doesn't go there directly.
      const traced = await traceRoadPiece({ from: last, to: snap.point, alternatives: snap.alternatives.filter(allowed) });
      if (!traced.ok) return refuse(traced.message);
      const piece = traced.value;
      const total = drawnLength(current) + piece.lengthM;
      // The road between the two points may bend out of the zone even when both ends are inside.
      const far = drawnReach({ lat: draft.lat, lng: draft.lng }, piece.path);
      if (far > limitM) {
        setDrawing((d) => d && { ...d, busy: false });
        return rejectOutside(at, far, "The road between those points");
      }
      if (detour) {
        const problem =
          detourLengthProblem(total) ??
          // The whole detour so far, so two short bits on a closed road add up.
          (usesClosedRoad([...current.path, ...piece.path], draft.segments)
            ? "That way uses a road this roadblock fully closes. Click on another road, so the detour goes round the closure."
            : null);
        if (problem) return refuse(problem);
      } else if (total > MAX_SEGMENT_M) {
        return refuse(`One segment can cover at most ${formatDistance(MAX_SEGMENT_M)}. Finish this one and draw another.`);
      }
      cover(piece.path);
      setDrawing((d) => {
        if (!d) return d;
        const points = [...d.points, piece.end];
        const legs = [...d.legs, piece];
        return { ...d, busy: false, points, legs, path: drawnPath(points, legs) };
      });
    } catch {
      // Our own server could not be reached (for example, the internet dropped).
      refuse("Couldn't reach our server. Check your connection and click again.");
    }
  }

  function finishDetour() {
    if (!drawing || drawing.busy || !draft) return;
    const detourRoute: DetourRoute = {
      path: compactPath(drawing.path),
      roads: detourRoadNames(drawnRoads(drawing)),
      lengthM: Math.round(drawnLength(drawing)),
    };
    const redrawn = !!draft.detourRoute;
    changeDraft((d) => ({ ...d, detourRoute }));
    setDrawing(null);
    toast.success(redrawn ? "Detour redrawn" : "Detour drawn", {
      description: `${detourLabel(detourRoute.roads)} · ${formatDistance(detourRoute.lengthM)}. Save the roadblock to add it to the receipt.`,
    });
  }

  function undoPoint() {
    setDrawing((d) => {
      if (!d || d.busy || !d.points.length) return d;
      const points = d.points.slice(0, -1);
      const legs = d.legs.slice(0, -1);
      return { ...d, points, legs, path: drawnPath(points, legs) };
    });
  }

  function finishDraw() {
    if (!drawing || drawing.busy || !draft) return;
    if (drawing.points.length < 2) {
      toast("Click at least two points along the road", { description: "Add a point at every corner or turn. The line follows the road between your points." });
      return;
    }
    if (drawing.kind === "detour") {
      finishDetour();
      return;
    }
    const segment: ClosureSegment = {
      id: newSegmentId(),
      kind: drawing.kind,
      road: dominantRoad(drawnRoads(drawing)),
      path: compactPath(drawing.path),
      lengthM: Math.round(drawnLength(drawing)),
    };
    // A full stretch closes the road all day, so it ends any daily hours (see syncClosure).
    const endsHours = segment.kind === "full" && !!draft.dailyWindow;
    changeDraft((d) => ({ ...d, road: d.road || segment.road, segments: [...(d.segments ?? []), segment] }));
    setDrawing(null);
    toast.success(`${segment.kind === "full" ? "Full" : "Partial"} block drawn on ${segment.road}`, {
      description: endsHours
        ? `${formatDistance(segment.lengthM)}. A full block closes the road all day, so this is now a full closure without daily hours.`
        : `${formatDistance(segment.lengthM)}. Save the roadblock to add it to the receipt.`,
    });
    if (segment.kind === "full" && draft.detourRoute && usesClosedRoad(draft.detourRoute.path, [segment])) {
      toast.warning("The detour now uses this closed stretch", {
        description: "Redraw the detour before saving, so drivers are not sent onto a closed road.",
      });
    }
  }

  /** Every change to the open roadblock's closure goes through here, so its type stays consistent (see syncClosure). */
  function changeDraft(fn: (d: Roadblock) => Roadblock) {
    setDraft((d) => d && fitRadius(syncClosure(d, fn(d))));
  }

  function updateSegments(fn: (segs: ClosureSegment[]) => ClosureSegment[]) {
    changeDraft((d) => ({ ...d, segments: fn(d.segments ?? []) }));
  }

  /* ---------- Rendering ---------- */

  const inspectorOpen = draft !== null;
  const drawLength = drawing ? drawnLength(drawing) : 0;
  const drawLook = drawing ? DRAW_LOOK[drawing.kind] : undefined;
  /** The second line of the drawing toolbar: what to do next. */
  const drawHint = !drawing
    ? ""
    : drawing.busy
      ? "Finding the road between your points…"
      : drawing.kind === "detour"
        ? drawing.points.length === 0
          ? `Click a road inside the blue circle (${formatDistance(draft?.radiusM ?? 0)}) where drivers leave the closed road`
          : drawing.points.length === 1
            ? "Click further along the way round. At a corner or turn, click the corner too"
            : `${detourLabel(detourRoadNames(drawnRoads(drawing)))} · Enter or click the last point to finish`
        : drawing.points.length === 0
          ? `Click a road inside the blue circle (${formatDistance(draft?.radiusM ?? 0)}) where the closure starts`
          : drawing.points.length === 1
            ? "Click further along the road. At a corner or turn, click the corner too"
            : `${dominantRoad(drawnRoads(drawing))} · Enter or click the last point to finish`;

  const toolButton = (t: { id: Tool; label: string; hint: string; icon: typeof MousePointer2; swatch: string }) => {
    const active = tool === t.id && !drawing;
    return (
      <Tooltip key={t.id}>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => {
              setDrawing(null);
              setTool(active && t.id !== "select" ? "select" : t.id);
            }}
            aria-pressed={active}
            aria-label={enlarged ? undefined : t.label}
            className={cn(
              "flex items-center gap-2.5 rounded-xl text-left text-sm transition",
              enlarged ? "w-full px-2 py-1.5" : "p-1",
              active ? "bg-blue-600 text-white shadow-md" : "text-slate-700 hover:bg-slate-100",
            )}
          >
            <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg text-white", active ? "bg-white/20" : t.swatch)}>
              <t.icon className="size-4" />
            </span>
            {enlarged && (
              <span className="min-w-0">
                <span className="block leading-tight font-medium">{t.label}</span>
                <span className={cn("block text-xs", active ? "text-blue-100" : "text-slate-500")}>{t.hint}</span>
              </span>
            )}
          </button>
        </TooltipTrigger>
        {!enlarged && (
          <TooltipContent side="bottom">
            {t.label} · {t.hint}
          </TooltipContent>
        )}
      </Tooltip>
    );
  };

  const tools = [
    { id: "select" as const, label: "Select & move", hint: "Click pins to edit, drag to move", icon: MousePointer2, swatch: "bg-slate-700" },
    ...CLOSURE_PRESETS,
  ];

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
      <RoadblocksNotice className="lg:col-span-2" />
      <LrtNotice feed={stationFeed} className="lg:col-span-2" />
      {/* ---------- Canvas ---------- */}
      <div
        className={cn(
          "mu-editor-canvas scroll-mt-24 overflow-hidden bg-slate-200",
          enlarged
            ? "mu-map-full fixed inset-0 z-40"
            : "relative isolate h-[620px] rounded-3xl shadow-sm ring-1 ring-slate-200 lg:sticky lg:top-24 lg:h-[calc(100vh-8rem)]",
        )}
      >
        <EditorMap
          lrt={stationFeed.status === "ok" ? stationFeed : null}
          roadblocks={canvasPins}
          pending={pending}
          archived={archive}
          placing={!!preset}
          selectedId={draft?.id ?? null}
          focus={focus}
          layers={layers}
          sizeToken={enlarged}
          padRight={inspectorOpen || (enlarged && showReceipt) ? 380 : 0}
          now={now}
          drawing={drawing}
          reject={reject}
          onMapClick={handleMapClick}
          onSelect={(id) => {
            if (preset || drawing) return;
            handleSelect(id);
          }}
          onMove={handleMove}
          onFinishDraw={finishDraw}
        />

        {/* Tool palette */}
        <div
          className={cn(
            "absolute z-[500] rounded-2xl border border-white/70 bg-white/95 p-1.5 shadow-xl",
            enlarged
              ? "top-20 left-3 flex max-h-[calc(100%-6.5rem)] w-60 flex-col gap-1 overflow-y-auto max-md:hidden"
              : "top-3 left-3 flex max-w-[calc(100%-1.5rem)] flex-wrap gap-1",
            !enlarged && inspectorOpen && "max-md:hidden",
          )}
        >
          {enlarged && <p className="px-2 pt-1 pb-0.5 text-xs font-semibold tracking-wider text-slate-400 uppercase">Place a roadblock</p>}
          {tools.map(toolButton)}
          {enlarged && (
            <>
              <div className="my-1 border-t border-slate-100" />
              <p className="flex items-center gap-1 px-2 pt-1 text-xs font-semibold tracking-wider text-slate-400 uppercase">
                <Layers className="size-3" /> Layers
              </p>
              {(
                [
                  ["line", "Mutiara LRT line"],
                  ["stations", "LRT stations"],
                  ["completed", "Completed (still public)"],
                  ["past", `Past roadblocks (${archive.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLayers((l) => ({ ...l, [key]: !l[key] }))}
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
                >
                  {layers[key] ? <Eye className="size-4 text-blue-600" /> : <EyeOff className="size-4 text-slate-400" />}
                  {label}
                </button>
              ))}
              <div className="my-1 border-t border-slate-100" />
              <p className="flex items-center gap-1 px-2 pt-1 text-xs font-semibold tracking-wider text-slate-400 uppercase">
                <Navigation className="size-3" /> Jump to area
              </p>
              <div className="px-1 pb-1">
                <Select
                  onValueChange={(v) => {
                    const a = AREAS.find((x) => x.id === v);
                    if (a) flyTo(a, 15);
                  }}
                >
                  <SelectTrigger className="h-9 w-full rounded-xl data-[size=default]:h-9">
                    <SelectValue placeholder="Choose area…" />
                  </SelectTrigger>
                  <SelectContent position="popper" className="z-[1300]">
                    {AREAS.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="my-1 border-t border-slate-100" />
              <ul className="space-y-1 px-2 pb-1 text-xs text-slate-500">
                <li className="flex items-center gap-2"><span className="h-1.5 w-5 rounded-full bg-red-600" /> Full block (drawn)</li>
                <li className="flex items-center gap-2"><span className="h-1.5 w-5 rounded-full bg-[repeating-linear-gradient(90deg,#f59e0b_0_6px,transparent_6px_9px)]" /> Partial block (drawn)</li>
                {(Object.keys(CLOSURE_TYPES) as ClosureTypeId[]).map((id) => (
                  <li key={id} className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ background: CLOSURE_TYPES[id].color }} /> {CLOSURE_TYPES[id].label} pin
                  </li>
                ))}
                <li className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-rose-600" /> Overdue</li>
                <li className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-emerald-500" /> Completed (still public)</li>
                <li className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-slate-400" /> Past roadblock (off the map)</li>
                <li className="flex items-center gap-2"><span className="rounded bg-blue-700 px-1 text-[10px] font-bold text-white">NEW</span> Queued change</li>
                <li className="flex items-center gap-2"><span className="rounded bg-teal-600 px-1 text-[10px] font-bold text-white">DONE</span> Queued to mark as done</li>
              </ul>
            </>
          )}
        </div>

        {/* Placement hint */}
        {preset && !drawing && (
          <div className={cn("pointer-events-none absolute inset-x-3 z-[500] flex justify-center", enlarged ? "top-20" : "top-16")}>
            <p className="rounded-full bg-slate-900/90 px-4 py-2 text-center text-sm text-white shadow-xl">
              Click the map to place a <b>{preset.label.toLowerCase()}</b> · Esc to cancel
            </p>
          </div>
        )}

        {/* Drawing toolbar */}
        {drawing && (
          <div
            className={cn(
              "absolute inset-x-3 z-[650] flex justify-center",
              enlarged ? "top-20 md:left-[16rem]" : "top-3",
              inspectorOpen && "md:right-[370px]",
            )}
          >
            <div className="w-full max-w-xl rounded-2xl bg-slate-900/95 p-2 text-white shadow-2xl ring-1 ring-white/10">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", drawLook?.swatch)}>
                  {drawing.busy ? <LoaderCircle className="size-4 animate-spin" /> : drawLook && <drawLook.icon className="size-4" />}
                </span>
                <div className="min-w-0 flex-1 text-sm leading-tight">
                  <p className="font-semibold">
                    {drawing.kind === "detour" ? "Drawing detour" : `Drawing ${drawing.kind} block`}
                    <span className="ml-1.5 font-normal text-slate-400">
                      {drawing.points.length} point{drawing.points.length === 1 ? "" : "s"}
                      {drawLength > 0 && ` · ${formatDistance(drawLength)}`}
                    </span>
                  </p>
                  <p className="truncate text-xs text-slate-400">{drawHint}</p>
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" className="h-8 rounded-full text-slate-200 hover:bg-white/10 hover:text-white" disabled={!drawing.points.length || drawing.busy} onClick={undoPoint}>
                    <Undo2 /> Undo
                  </Button>
                  <Button size="sm" variant="ghost" className="h-8 rounded-full text-slate-200 hover:bg-white/10 hover:text-white" onClick={() => setDrawing(null)}>
                    <X /> Cancel
                  </Button>
                  <Button size="sm" className="h-8 rounded-full bg-blue-600 hover:bg-blue-500" disabled={drawing.points.length < 2 || drawing.busy} onClick={finishDraw}>
                    <Check /> Finish
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Top-right actions */}
        {!drawing && (
          <div className={cn("absolute z-[500] flex gap-2", enlarged ? "top-20" : "top-3", inspectorOpen && !enlarged ? "right-[370px] max-md:hidden" : "right-3")}>
            {enlarged && !inspectorOpen && (
              <Button variant="outline" onClick={() => setShowReceipt((v) => !v)} className="h-10 rounded-full bg-white/95 shadow-lg">
                <ReceiptText /> <span className="max-sm:hidden">{showReceipt ? "Hide receipt" : "Show receipt"}</span>
                {pending.length > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-xs text-white">{pending.length}</span>}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => setEnlarged((v) => !v)}
              aria-label={enlarged ? "Exit full screen" : "Enlarge map"}
              className="h-10 rounded-full bg-white/95 shadow-lg"
            >
              {enlarged ? <Minimize2 /> : <Maximize2 />}
              <span className={cn("max-sm:hidden", inspectorOpen && !enlarged && "hidden")}>{enlarged ? "Exit full screen" : "Enlarge Map"}</span>
            </Button>
          </div>
        )}

        {/* Right dock: inspector, or the receipt in full screen */}
        {inspectorOpen && draft && (
          <div
            className={cn(
              "absolute right-3 bottom-3 z-[600] w-[350px] max-w-[calc(100%-1.5rem)]",
              enlarged ? "top-[8.25rem]" : "top-3",
              drawing && "max-md:hidden",
            )}
          >
            <RoadblockInspector
              draft={draft}
              isNew={isNew}
              takingDown={takingDown}
              archived={openPast}
              drawingKind={drawing?.kind ?? null}
              minRadius={smallestRadius(draft, drawing?.path)}
              onCancel={closeInspector}
              onLocate={(rb) => flyTo(rb)}
              onDraw={(kind) => (drawing?.kind === kind ? setDrawing(null) : startDraw(kind))}
              onLocateSegment={(seg) => setFocus({ kind: "bounds", points: seg.path, key: `seg-${seg.id}-${Date.now()}` })}
              onRemoveSegment={(id) => updateSegments((segs) => segs.filter((s) => s.id !== id))}
              onShowDetour={() => setFocus({ kind: "bounds", points: detourFocusPoints(draft), key: `show-detour-${draft.id}-${Date.now()}`, maxZoom: 17 })}
              onRemoveDetour={() => {
                changeDraft((d) => ({ ...d, detourRoute: undefined }));
                toast("Detour deleted", { description: "Save the roadblock to add this to the receipt." });
              }}
              onModesChange={(modes) => setDraft((d) => d && blockTraffic(d, modes))}
              // Never smaller than what is drawn, also while a line is still being drawn.
              onRadiusChange={(radiusM) => setDraft((d) => d && fitRadius({ ...d, radiusM }, drawing?.path))}
              onPatch={(patch) => changeDraft((d) => ({ ...d, ...patch }))}
              onToggleSegmentKind={(id) => {
                const seg = draft.segments?.find((s) => s.id === id);
                if (seg?.kind === "partial" && draft.dailyWindow) {
                  toast("Now a full closure", { description: "A full block closes the road all day, so the daily hours were removed." });
                }
                updateSegments((segs) => segs.map((s) => (s.id === id ? { ...s, kind: s.kind === "full" ? "partial" : "full" } : s)));
              }}
              onSave={(rb) => {
                queueChange({ kind: isNew ? "add" : "edit", roadblock: rb });
                toast.success(isNew ? `Added ${rb.road} to the receipt` : `Queued changes to ${rb.road}`);
                closeInspector();
              }}
              onRemove={(rb) => {
                queueChange({ kind: "remove", roadblock: rb });
                toast(`Queued: remove ${rb.road}`, { description: "It comes off the public map when you post. You can restore it from Past roadblocks." });
                closeInspector();
              }}
              onMarkDone={(rb) => {
                queueChange({ kind: "done", roadblock: rb });
                toast.success(`Queued: mark ${rb.road} as done`, { description: "It comes off the public map and home page when you post." });
                closeInspector();
              }}
              onRestore={(rb) => {
                queueChange({ kind: "restore", roadblock: rb });
                toast.success(`Queued: restore ${rb.road}`, { description: "It goes back on the public map when you post." });
                closeInspector();
              }}
            />
          </div>
        )}
        {enlarged && !inspectorOpen && showReceipt && (
          <div className="absolute top-[8.25rem] right-3 bottom-3 z-[500] w-[350px] max-w-[calc(100%-1.5rem)] overflow-y-auto">
            <AuditReceipt compact onSelect={handleReceiptSelect} onReview={reviewReceipt} />
          </div>
        )}

      </div>

      {/* ---------- Receipt + announcement queue ---------- */}
      <div className="min-w-0 space-y-6">
        {!enlarged && <AuditReceipt selectedId={draft?.id} onSelect={handleReceiptSelect} onPosted={closeIfPosted} />}
        <AnnouncementQueue />
        <PastRoadblocks
          shownOnMap={layers.past}
          onShownOnMapChange={(past) => setLayers((l) => ({ ...l, past }))}
          selectedId={openPast ? draft?.id : null}
          onShow={showPast}
        />
      </div>
    </div>
  );
}
