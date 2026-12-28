import { z } from "zod";
import { isAreaId } from "@/lib/areas";
import { RADIUS_MAX, RADIUS_MIN, zoneProblem } from "@/lib/blocked-zone";
import { effectiveClosure } from "@/lib/closure-type";
import { detourProblem } from "@/lib/detour";
import { formatDistance } from "@/lib/geo";
import { SITE_IMAGES, TRAVEL_MODES } from "@/lib/mock-data";
import { FINISHED_PHASE } from "@/lib/roadblock-phases";
import { isRealDay, malaysiaDay } from "@/lib/time";
import type { PendingChange, Roadblock } from "@/lib/types";
import { roadPointSchema } from "./road";

/**
 * What the server accepts when an admin posts roadblocks. The form in the Post tab uses the same
 * rules (roadblockProblem), but anyone can call a Server Action without our form, so the server
 * checks again. The limits match the database rules (migrations create_roadblocks and roadblock_phases).
 */

export const ROAD_MAX = 120;
export const DESCRIPTION_MAX = 1000;
export const DETOUR_NOTE_MAX = 500;
export const MAX_LINE_POINTS = 2000;
export const MAX_DETOUR_ROADS = 50;
/** At most this many roadblocks in one post. */
export const MAX_POST_ROADBLOCKS = 20;
/**
 * All the roadblocks of one post, as text, stay under this many characters. One request may be
 * 4.5 MB on Vercel, and the PDFs of a post may already use 4 MB of it.
 */
const MAX_POST_TEXT = 300_000;
const MAX_SEGMENTS = 30;

const PICK_MODES = "Pick who is blocked: cars, motorcycles or pedestrians.";
const PICK_PHASE = "Pick a construction phase from the list.";

/** At least one kind of traffic, each once, always in the same order. */
const modesSchema = z
  .array(z.enum(["car", "motorcycle", "pedestrian"], { error: PICK_MODES }), { error: PICK_MODES })
  .min(1, PICK_MODES)
  .transform((picked) => TRAVEL_MODES.map((m) => m.value).filter((mode) => picked.includes(mode)));

/** A line drawn on the map. */
const lineSchema = z
  .array(roadPointSchema)
  .min(2, "A drawn line needs at least two points.")
  .max(MAX_LINE_POINTS, "A drawn line has too many points. Draw it in two parts.");

/** "22:00" */
const clockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick real daily hours.");

const roadblockSchema = z
  .object({
    road: z
      .string({ error: "Enter the road name." })
      .trim()
      .min(3, "Enter the road name.")
      .max(ROAD_MAX, `Keep the road name to ${ROAD_MAX} characters or fewer.`),
    areaId: z.string({ error: "Pick an area." }).refine(isAreaId, "Pick an area from the list."),
    ...roadPointSchema.shape, // lat and lng: the pin, inside Penang
    closure: z.enum(["full", "partial"]),
    modes: modesSchema,
    radiusM: z
      .number()
      .int()
      .min(RADIUS_MIN, `The blocked zone must be at least ${formatDistance(RADIUS_MIN)}.`)
      .max(RADIUS_MAX, `The blocked zone can be at most ${formatDistance(RADIUS_MAX)}.`),
    status: z.enum(["scheduled", "active", "completed"]),
    // Whole days in Malaysia, like the calendar the admin picks them in.
    startDay: z.string().refine(isRealDay, "Pick a real start date."),
    endDay: z.string().refine(isRealDay, "Pick a real end date."),
    dailyWindow: z
      .object({ start: clockSchema, end: clockSchema })
      .refine((w) => w.start !== w.end, "The daily hours need a different closing and reopening time.")
      .nullable(),
    phaseIndex: z.number().int().min(0, PICK_PHASE).max(FINISHED_PHASE, PICK_PHASE),
    // The reason for the closure is written here, so it can't be empty.
    description: z
      .string()
      .trim()
      .min(1, "Write in the description why the road is closed.")
      .max(DESCRIPTION_MAX, "Keep the description to 1,000 characters or fewer."),
    detour: z.string().trim().max(DETOUR_NOTE_MAX, `Keep the detour note to ${DETOUR_NOTE_MAX} characters or fewer.`),
    detourRoute: z
      .object({ path: lineSchema, roads: z.array(z.string().trim().min(1).max(ROAD_MAX)).max(MAX_DETOUR_ROADS) })
      .nullable(),
    // Which of our own photos, as a number. A link is refused, so no outside picture can get in.
    photo: z.number().int().min(0).max(SITE_IMAGES.length - 1),
    segments: z
      .array(z.object({ kind: z.enum(["full", "partial"]), road: z.string().trim().max(ROAD_MAX), path: lineSchema, modes: modesSchema.optional() }))
      .max(MAX_SEGMENTS, `One roadblock can have at most ${MAX_SEGMENTS} drawn stretches.`),
  })
  // z.object drops every field it does not list, so "created_by" or "archive_reason" never get through.
  .superRefine((rb, ctx) => {
    // Days in YYYY-MM-DD form sort the same way as text, so < compares them correctly.
    const problem =
      rb.endDay < rb.startDay
        ? "End date must not be before the start date."
        : // The circle covers every closed road and the detour,
          // and a detour must never send drivers onto a road this roadblock closes.
          (zoneProblem(rb) ?? detourProblem(rb));
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  })
  .transform((rb) => ({
    ...rb,
    // Drawn stretches decide: any fully closed one makes it a full closure.
    closure: effectiveClosure(rb),
    // Work that begins later has no phase yet. On its first day it then shows as "Just started".
    phaseIndex: rb.status === "scheduled" ? 0 : rb.phaseIndex,
  }));

/** One checked roadblock, ready to be saved (see toRoadblockPayload in src/lib/data/roadblock-feed.ts). */
export type RoadblockInput = z.output<typeof roadblockSchema>;

/** The fields we send for one roadblock. Its id, drawn lengths and "last updated" are not sent: the database and the app work them out. */
function toInput(rb: Roadblock): z.input<typeof roadblockSchema> {
  return {
    road: rb.road,
    areaId: rb.areaId,
    lat: rb.lat,
    lng: rb.lng,
    closure: rb.closure,
    modes: rb.modes,
    radiusM: rb.radiusM,
    status: rb.status,
    startDay: malaysiaDay(rb.startDate),
    endDay: malaysiaDay(rb.endDate),
    dailyWindow: rb.dailyWindow ?? null,
    phaseIndex: rb.phaseIndex,
    description: rb.description,
    detour: rb.detour,
    detourRoute: rb.detourRoute ? { path: rb.detourRoute.path, roads: rb.detourRoute.roads } : null,
    photo: Math.max(0, SITE_IMAGES.indexOf(rb.image)),
    segments: (rb.segments ?? []).map(({ kind, road, path, modes }) => ({ kind, road, path, modes })),
  };
}

/** For the admin's form: the first reason this roadblock can't be posted, or null when it is fine. */
export function roadblockProblem(rb: Roadblock): string | null {
  const parsed = roadblockSchema.safeParse(toInput(rb));
  return parsed.success ? null : (parsed.error.issues[0]?.message ?? "Check the roadblock and try again.");
}

/** Our own form never sends these, so the page is probably an old one. */
const NOT_FOUND = "We couldn't tell which roadblock to change. Refresh the page and try again.";
const UNKNOWN_KIND = "We don't know this kind of change. Refresh the page and try again.";
const savedId = z.uuid({ error: NOT_FOUND });

/**
 * One change to the roadblocks. Each kind has its own fields: a new roadblock has no id yet (the
 * database makes it), and a removed one needs only its id. Its details stay as they are in the database.
 */
const changeSchema = z.discriminatedUnion(
  "kind",
  [
    z.object({ kind: z.literal("add"), roadblock: roadblockSchema }),
    z.object({ kind: z.enum(["edit", "restore"]), id: savedId, roadblock: roadblockSchema }),
    z.object({
      kind: z.literal("done"),
      id: savedId,
      roadblock: roadblockSchema.refine((rb) => rb.status === "completed", "Set the construction phase to Finished before you mark it as done."),
    }),
    z.object({ kind: z.literal("remove"), id: savedId }),
  ],
  { error: UNKNOWN_KIND },
);
const changesSchema = z
  .array(changeSchema)
  .max(MAX_POST_ROADBLOCKS, `A post can have at most ${MAX_POST_ROADBLOCKS} roadblocks. Post some of them first.`);

export type RoadblockChange = z.output<typeof changesSchema>[number];

/** The browser packs the queued roadblock changes into one text field (JSON) of the post. */
export function roadblockChangesField(changes: PendingChange[]): string {
  return JSON.stringify(
    changes.map(({ kind, roadblock }) => ({
      kind,
      id: kind === "add" ? undefined : roadblock.id, // JSON leaves out a field that is undefined
      roadblock: kind === "remove" ? undefined : toInput(roadblock),
    })),
  );
}

const UNREADABLE = { ok: false as const, message: "We couldn't read the roadblocks in this post. Refresh the page and try again." };

/**
 * The other end, on the server: every roadblock must pass, or the post is refused as a whole.
 * The message starts with the road it is about.
 */
export function parseRoadblockChanges(
  raw: FormDataEntryValue | null,
): { ok: true; changes: RoadblockChange[] } | { ok: false; message: string } {
  if (typeof raw !== "string") return UNREADABLE;
  if (raw.length > MAX_POST_TEXT) {
    return { ok: false, message: "There is too much drawing in one post. Post some of the roadblocks first, then the rest." };
  }
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return UNREADABLE;
  }
  const parsed = changesSchema.safeParse(input);
  if (parsed.success) return { ok: true, changes: parsed.data };

  const issue = parsed.error.issues[0];
  const index = issue?.path[0];
  if (typeof index !== "number") return issue?.code === "too_big" ? { ok: false, message: issue.message } : UNREADABLE;
  const road = (input as { roadblock?: { road?: unknown } }[])[index]?.roadblock?.road;
  const name = typeof road === "string" && road.trim() ? road.trim().slice(0, ROAD_MAX) : `Roadblock ${index + 1}`;
  return { ok: false, message: `${name}: ${issue.message}` };
}
