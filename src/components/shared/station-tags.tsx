import { Warehouse } from "lucide-react";
import type { Station } from "@/lib/types";
import { cn } from "@/lib/utils";

/** The small labels of a station: Interchange, Provisional station, Depot nearby. */
export function StationTags({ station }: { station: Station }) {
  const tags = [
    station.interchange && { label: "Interchange", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
    station.provisional && { label: "Provisional station", cls: "bg-slate-100 text-slate-700 ring-slate-200" },
    station.depot && { label: "Depot nearby", cls: "bg-slate-100 text-slate-700 ring-slate-200", Icon: Warehouse },
  ].filter((t) => !!t);
  return tags.map(({ label, cls, Icon }) => (
    <span key={label} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1", cls)}>
      {Icon && <Icon className="size-3" />}
      {label}
    </span>
  ));
}
