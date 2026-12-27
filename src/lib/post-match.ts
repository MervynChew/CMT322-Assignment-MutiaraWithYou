import { AREAS, areaText, type AreaChoice } from "./areas";
import { formatDate, malaysiaDay, malaysiaMidnight } from "./time";
import type { PendingChange, RoadblockStatus } from "./types";

/**
 * In the Post tab, an announcement tells the public about the roadblocks in the same post. So it has
 * the same location, and its dates cover all the closed days: the same days, or earlier and later.
 * The form uses these rules to fill itself in, and the server uses them to check the post.
 */

/** What an announcement needs to know about one roadblock in its post. Days are "YYYY-MM-DD". */
export type PostedRoadblock = {
  areaId: string;
  /** The first and last closed day. null when this change opens the road (done, removed, completed). */
  days: { start: string; end: string } | null;
};

/** The closed days that count for this kind of change. */
export function closedDays(kind: PendingChange["kind"], rb: { status: RoadblockStatus; startDay: string; endDay: string }): PostedRoadblock["days"] {
  return kind === "done" || kind === "remove" || rb.status === "completed" ? null : { start: rb.startDay, end: rb.endDay };
}

/** The roadblock changes on the receipt, as the announcement form needs them. */
export function postedRoadblocks(changes: PendingChange[]): PostedRoadblock[] {
  return changes.map(({ kind, roadblock: rb }) => ({
    areaId: rb.areaId,
    days: closedDays(kind, { status: rb.status, startDay: malaysiaDay(rb.startDate), endDay: malaysiaDay(rb.endDate) }),
  }));
}

/** The locations an announcement may have: where the roadblocks are. */
export function allowedAreas(roadblocks: PostedRoadblock[]): string[] {
  return AREAS.map((a) => a.id).filter((id) => roadblocks.some((r) => r.areaId === id));
}

/**
 * The location shown in the form. `picked` is what the admin pressed: undefined = nothing pressed
 * yet, null = everything taken off. With roadblocks in the post, only their locations are left.
 */
export function areasFor(picked: AreaChoice | undefined, roadblocks: PostedRoadblock[]): AreaChoice {
  if (roadblocks.length === 0) return picked ?? null;
  if (picked === null) return null;
  const allowed = allowedAreas(roadblocks);
  const kept = allowed.filter((id) => picked?.includes(id));
  return kept.length ? kept : allowed;
}

/** From the first closed day to the last one, for the roadblocks in these locations (null = all of them). */
export function closedPeriod(roadblocks: PostedRoadblock[], areaIds: AreaChoice): { start: string; end: string } | null {
  const days = roadblocks.filter((r) => !areaIds || areaIds.includes(r.areaId)).flatMap((r) => r.days ?? []);
  if (days.length === 0) return null;
  // Days in YYYY-MM-DD form sort the same way as text.
  return { start: days.map((d) => d.start).sort()[0], end: days.map((d) => d.end).sort().at(-1)! };
}

/** The dates to fill in: the same days as the roadblock. */
export function suggestedPeriod(roadblocks: PostedRoadblock[], areaIds: AreaChoice, today: string): { start: string; end: string } | null {
  const closed = closedPeriod(roadblocks, areaIds);
  if (!closed) return null;
  // An overdue roadblock ended in the past, but a new notice must not be over already.
  return { start: closed.start, end: closed.end > today ? closed.end : today };
}

/** Why an announcement does not fit the roadblocks of its post, or null when it does. */
export function matchProblem(
  a: { areaIds: string[]; periodStart: string | null; periodEnd: string | null },
  roadblocks: PostedRoadblock[],
): { message: string; field: "areaIds" | "period" } | null {
  if (roadblocks.length === 0) return null;
  const allowed = allowedAreas(roadblocks);
  const areaIds = a.areaIds.length ? a.areaIds : AREAS.map((x) => x.id); // an empty list means all areas
  if (!areaIds.every((id) => allowed.includes(id))) {
    return { field: "areaIds", message: `Pick only where the roadblocks in this post are: ${areaText(allowed)}.` };
  }
  const closed = closedPeriod(roadblocks, areaIds);
  if (!closed) return null;
  const day = (d: string) => formatDate(malaysiaMidnight(d));
  if (!a.periodStart || a.periodStart > closed.start) {
    return { field: "period", message: `The effective date must be on or before the day the roadblock starts (${day(closed.start)}).` };
  }
  if (!a.periodEnd || a.periodEnd < closed.end) {
    return { field: "period", message: `The period must end on or after the day the roadblock ends (${day(closed.end)}).` };
  }
  return null;
}
