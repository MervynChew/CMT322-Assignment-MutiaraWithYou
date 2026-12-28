"use client";

// Client-only Leaflet layers shared by the public map and the admin editor.
import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { Marker, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet";
import type { ScreenBox } from "@/lib/screen-box";
import { linePaths } from "@/lib/stations";
import type { LatLng, LrtNetwork, Station } from "@/lib/types";
import { stationButtonIcon, stationIcon } from "./pins";
import { StationPopup } from "./station-popup";

/** For a map where a click on a station opens its details. */
export type StationDetailsOptions = {
  /** The part of the screen that nothing covers. The details box is kept inside it. */
  freeArea: () => ScreenBox;
  onOpen: () => void;
};

export const PENANG_CENTER: [number, number] = [5.355, 100.305];

export function BaseLayers({
  lrt,
  showStations = true,
  showLine = true,
  stationDetails,
}: {
  /** The LRT line from the database, or null when it could not be read. */
  lrt: LrtNetwork | null;
  showStations?: boolean;
  showLine?: boolean;
  /** Left out on the admin map: there a station only shows its name. */
  stationDetails?: StationDetailsOptions;
}) {
  const lines = useMemo(() => (lrt ? linePaths(lrt) : []), [lrt]);
  return (
    <>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      {/* Mutiara LRT: the main line and the sea link, meeting at Macallum */}
      {showLine && lines.map((line, i) => <LrtLine key={i} positions={line} />)}
      {showStations && lrt?.stations.map((s) => <StationPin key={s.code} station={s} details={stationDetails} />)}
    </>
  );
}

function StationPin({ station: s, details }: { station: Station; details?: StationDetailsOptions }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<L.Marker>(null);

  // The pin is a button without text, so give it a name for screen readers.
  useEffect(() => {
    ref.current?.getElement()?.setAttribute("aria-label", `${s.code} ${s.name}, LRT station`);
  }, [s.code, s.name]);

  return (
    <Marker
      ref={ref}
      position={[s.lat, s.lng]}
      icon={details ? stationButtonIcon : stationIcon}
      zIndexOffset={-500}
      eventHandlers={{
        popupopen: () => {
          setOpen(true);
          details?.onOpen();
        },
        popupclose: () => setOpen(false),
      }}
    >
      {/* The name on hover, but not together with the box, which starts with the name */}
      {!open && (
        <Tooltip direction="top" offset={[0, -10]}>
          <span className="font-semibold">
            {s.code} {s.name}
          </span>{" "}
          · LRT station
          {s.interchange && " · Interchange"}
          {s.provisional && " · Provisional"}
        </Tooltip>
      )}
      {details && <StationPopup station={s} open={open} freeArea={details.freeArea} />}
    </Marker>
  );
}

function LrtLine({ positions }: { positions: LatLng[] }) {
  return (
    <>
      <Polyline positions={positions} interactive={false} pathOptions={{ color: "#ffffff", weight: 9, opacity: 0.9 }} />
      <Polyline positions={positions} interactive={false} pathOptions={{ color: "#1e40af", weight: 5, opacity: 0.85, dashArray: "1 10", lineCap: "round" }} />
      <Polyline positions={positions} interactive={false} pathOptions={{ color: "#1e40af", weight: 2, opacity: 0.7 }} />
    </>
  );
}

export type MapFocus =
  | { kind: "point"; at: LatLng; zoom?: number; key: string }
  | {
      kind: "bounds";
      points: LatLng[];
      key: string;
      /** Space to keep clear at the top-left, e.g. for a card floating over the map. */
      padTopLeft?: [number, number];
      /** Space to keep clear at the bottom-right, e.g. for a bar along the bottom on phones. */
      padBottomRight?: [number, number];
      /** Don't zoom in further than this (a short line would otherwise fill the screen). */
      maxZoom?: number;
      /** Never zoom out: a map that is already closer stays that close, and only shows the first point. */
      zoomInOnly?: boolean;
    };

/** Animates the map whenever `focus.key` changes (and once each time the map is shown again). */
export function FocusController({ focus, padRight = 0 }: { focus: MapFocus | null; padRight?: number }) {
  const map = useMap();
  useEffect(() => {
    if (!focus) return;
    // The map leaves for another place, so a station's box would be left behind.
    map.closePopup();
    if (focus.kind === "point") {
      map.flyTo([focus.at.lat, focus.at.lng], focus.zoom ?? 16, { duration: 0.8 });
    } else if (focus.points.length) {
      const bounds = L.latLngBounds(focus.points.map((p) => [p.lat, p.lng] as [number, number]));
      const paddingTopLeft = L.point(focus.padTopLeft ?? [40, 110]);
      const paddingBottomRight = L.point(focus.padBottomRight ?? [padRight + 40, 40]);
      const fits = Math.min(map.getBoundsZoom(bounds, false, paddingTopLeft.add(paddingBottomRight)), focus.maxZoom ?? Infinity);
      if (focus.zoomInOnly && map.getZoom() > fits) {
        map.panInside([focus.points[0].lat, focus.points[0].lng], { paddingTopLeft, paddingBottomRight });
        return;
      }
      map.flyToBounds(bounds, { paddingTopLeft, paddingBottomRight, maxZoom: focus.maxZoom, duration: 0.8 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when the focus key changes
  }, [focus?.key]);
  return null;
}

/** Tells Leaflet to re-measure its container (e.g. after toggling full-screen). */
export function SizeInvalidator({ token }: { token: unknown }) {
  const map = useMap();
  useEffect(() => {
    const id = setTimeout(() => map.invalidateSize(), 320);
    return () => clearTimeout(id);
  }, [map, token]);
  return null;
}
