"use client";

import { useEffect, useRef } from "react";
import { CalendarClock, Construction, MapPin } from "lucide-react";
import { Popup, useMap } from "react-leaflet";
import { StationTags } from "@/components/shared/station-tags";
import { shiftInto, type ScreenBox } from "@/lib/screen-box";
import { openingText, stageText } from "@/lib/stations";
import { formatDate } from "@/lib/time";
import type { Station } from "@/lib/types";

/**
 * The small box beside a station on the public map. It must be a child of the station's <Marker>:
 * then Leaflet opens it on a click, keeps it at the pin, and closes it when another one opens.
 */
export function StationPopup({ station, open, freeArea }: { station: Station; open: boolean; freeArea: () => ScreenBox }) {
  return (
    // autoPan off: Leaflet would move the map again at every redraw. <Details> moves it once.
    <Popup className="mu-station-box" minWidth={264} maxWidth={264} offset={[0, -5]} autoPan={false}>
      {open && <Details station={station} freeArea={freeArea} />}
    </Popup>
  );
}

function Details({ station, freeArea }: { station: Station; freeArea: () => ScreenBox }) {
  const map = useMap();
  const ref = useRef<HTMLDivElement>(null);

  // Once, when the box opens: if the search card or the phone menu covers it, move the map a little.
  useEffect(() => {
    // One frame later, because Leaflet places the box only after React has filled it.
    const frame = requestAnimationFrame(() => {
      const box = ref.current?.closest(".leaflet-popup")?.getBoundingClientRect();
      if (!box) return;
      const [x, y] = shiftInto(box, freeArea());
      if (x || y) map.panBy([x, y]);
    });
    return () => cancelAnimationFrame(frame);
  }, [map, freeArea]);

  // Leaflet closes a box with Escape only while the map has the keyboard focus. After a click the pin has it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") map.closePopup();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [map]);

  const { update } = station;
  return (
    <div ref={ref} className="p-4 text-sm leading-snug text-slate-700">
      <div className="flex flex-wrap items-center gap-1.5 pr-7">
        <span className="rounded-full bg-blue-700 px-2 py-0.5 font-mono text-xs font-semibold text-white">{station.code}</span>
        <StationTags station={station} />
      </div>
      <h3 className="mt-1.5 text-base leading-tight font-bold tracking-tight text-slate-900">{station.name}</h3>
      <ul className="mt-3 space-y-2">
        <li className="flex gap-2">
          <Construction aria-hidden className="mt-0.5 size-4 shrink-0 text-blue-700" />
          <span>
            {update ? stageText(update.stage) : "No update yet"}
            {update && <span className="block text-xs text-slate-500">Updated {formatDate(update.updatedAt)}</span>}
          </span>
        </li>
        <li className="flex gap-2">
          <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0 text-blue-700" />
          <span>Target opening: {openingText(station)}</span>
        </li>
        {station.nearby.length > 0 && (
          <li className="flex gap-2">
            <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-blue-700" />
            <span>Nearby: {station.nearby.join(", ")}</span>
          </li>
        )}
      </ul>
    </div>
  );
}
