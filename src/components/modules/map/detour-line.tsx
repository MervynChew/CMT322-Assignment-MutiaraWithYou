"use client";

// Client-only (react-leaflet): draws a roadblock's detour, the way round it.
import { memo, useMemo } from "react";
import { CircleMarker, Polyline, Tooltip } from "react-leaflet";
import { detourEnds, detourLabel } from "@/lib/detour";
import { formatDistance } from "@/lib/geo";
import type { DetourRoute } from "@/lib/types";

/** Green: the "go this way" colour, apart from red and amber closures and the blue LRT line. */
export const DETOUR_COLOR = "#059669";

/**
 * A solid green line with a white edge, so it reads on any street colour.
 * The start dot is hollow and the end dot is filled, so the driving direction is clear.
 * Memoized, like SegmentLines: a new positions array makes Leaflet redraw the line.
 */
export const DetourLine = memo(function DetourLine({ route, muted = false }: { route: DetourRoute; muted?: boolean }) {
  const positions = useMemo(() => route.path.map((p) => [p.lat, p.lng] as [number, number]), [route.path]);
  if (positions.length < 2) return null;
  const ends = detourEnds(route);
  const color = muted ? "#94a3b8" : DETOUR_COLOR;
  return (
    <>
      <Polyline
        positions={positions}
        interactive={false}
        pathOptions={{ color: "#ffffff", weight: 11, opacity: 0.95, lineCap: "round", lineJoin: "round" }}
      />
      <Polyline positions={positions} pathOptions={{ color, weight: 6, lineCap: "round", lineJoin: "round" }}>
        <Tooltip sticky>
          <span className="font-semibold">Detour</span> · {detourLabel(route.roads)} · {formatDistance(route.lengthM)}
        </Tooltip>
      </Polyline>
      <CircleMarker center={[ends.start.lat, ends.start.lng]} radius={7} pathOptions={{ color, weight: 3, fillColor: "#ffffff", fillOpacity: 1 }}>
        <Tooltip direction="top" offset={[0, -8]}>
          {ends.startLabel}
        </Tooltip>
      </CircleMarker>
      <CircleMarker center={[ends.end.lat, ends.end.lng]} radius={7} pathOptions={{ color: "#ffffff", weight: 3, fillColor: color, fillOpacity: 1 }}>
        <Tooltip direction="top" offset={[0, -8]}>
          {ends.endLabel}
        </Tooltip>
      </CircleMarker>
    </>
  );
});
