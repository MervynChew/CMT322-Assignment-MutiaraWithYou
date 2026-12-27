import { describe, expect, test } from "bun:test";
import {
  currentStatus,
  readPastRoadblockFeed,
  readRoadblockFeed,
  staleChangeMessage,
  toChangePayload,
  toPastRoadblock,
  toRoadblock,
  toRoadblockPayload,
  type PastRoadblockRow,
  type RoadblockRow,
} from "@/lib/data/roadblock-feed";
import { polylineLength } from "@/lib/geo";
import { SITE_IMAGES } from "@/lib/mock-data";
import { formatPeriod, isOverdue, malaysiaDay } from "@/lib/time";
import type { Roadblock } from "@/lib/types";
import { parseRoadblockChanges, roadblockChangesField, type RoadblockChange } from "@/lib/validation/roadblock";

// Roadblocks come from the tables public.roadblocks and public.roadblock_segments. These tests check
// how a row becomes the Roadblock shape the screens use, and how a new one is written back.

/** One row as Supabase sends it: map points are longitude first, times have seconds. */
const row: RoadblockRow = {
  id: "5f0c2b1e-9a77-4d3e-8c1a-2b6f0e4d9a10",
  road: "Jalan Sultan Azlan Shah",
  area_id: "sungai-nibong",
  pin: { type: "Point", coordinates: [100.3012, 5.344] },
  closure: "partial",
  modes: ["car", "motorcycle"],
  radius_m: 300,
  status: "active",
  start_date: "2027-01-05",
  end_date: "2027-02-05",
  closes_at: "22:00:00",
  reopens_at: "06:00:00",
  phase_index: 2,
  description: "Lane closures for bored piling.",
  detour_note: "Expect delays.",
  detour_path: { type: "LineString", coordinates: [[100.3, 5.343], [100.302, 5.345]] },
  detour_roads: ["Jalan Tengku Kudin"],
  photo: 1,
  updated_at: "2026-12-27T02:30:15.123456+00:00",
  roadblock_segments: [
    { id: "s1", kind: "partial", road: "Jalan Sultan Azlan Shah", path: { type: "LineString", coordinates: [[100.301, 5.3438], [100.3015, 5.3443]] }, modes: ["car"] },
    { id: "s2", kind: "partial", road: "", path: { type: "LineString", coordinates: [[100.3015, 5.3443], [100.302, 5.3445]] }, modes: null },
  ],
};

describe("toRoadblock: one database row becomes one Roadblock", () => {
  test("every column goes to its field, and map points turn into latitude and longitude", () => {
    const detour = [{ lat: 5.343, lng: 100.3 }, { lat: 5.345, lng: 100.302 }];
    const line1 = [{ lat: 5.3438, lng: 100.301 }, { lat: 5.3443, lng: 100.3015 }];
    const line2 = [{ lat: 5.3443, lng: 100.3015 }, { lat: 5.3445, lng: 100.302 }];
    expect(toRoadblock(row)).toEqual({
      id: "5f0c2b1e-9a77-4d3e-8c1a-2b6f0e4d9a10",
      road: "Jalan Sultan Azlan Shah",
      areaId: "sungai-nibong",
      lat: 5.344,
      lng: 100.3012,
      closure: "partial",
      modes: ["car", "motorcycle"],
      radiusM: 300,
      status: "active",
      startDate: "2027-01-04T16:00:00.000Z",
      endDate: "2027-02-05T15:59:59.999Z",
      dailyWindow: { start: "22:00", end: "06:00" },
      phaseIndex: 2,
      description: "Lane closures for bored piling.",
      detour: "Expect delays.",
      detourRoute: { path: detour, roads: ["Jalan Tengku Kudin"], lengthM: Math.round(polylineLength(detour)) },
      image: SITE_IMAGES[1],
      lastUpdated: "2026-12-27T02:30:15.123Z",
      segments: [
        { id: "s1", kind: "partial", road: "Jalan Sultan Azlan Shah", path: line1, lengthM: Math.round(polylineLength(line1)), modes: ["car"] },
        { id: "s2", kind: "partial", road: "", path: line2, lengthM: Math.round(polylineLength(line2)), modes: undefined },
      ],
    });
  });

  test("a plain roadblock has no daily hours, no detour and no drawn lines", () => {
    const plain = toRoadblock({ ...row, closes_at: null, reopens_at: null, detour_path: null, detour_roads: [], roadblock_segments: [] });
    expect(plain.dailyWindow).toBeUndefined();
    expect(plain.detourRoute).toBeUndefined();
    expect(plain.segments).toEqual([]);
  });

  test("the last day still counts: overdue starts only after it ends in Malaysia", () => {
    const rb = toRoadblock(row);
    expect(formatPeriod(rb.startDate, rb.endDate)).toBe("5 Jan – 5 Feb 2027");
    expect(isOverdue(rb, Date.parse("2027-02-05T23:00:00+08:00"))).toBe(false);
    expect(isOverdue(rb, Date.parse("2027-02-06T00:00:00+08:00"))).toBe(true);
  });

  test("a photo number this version of the app does not have shows the first photo", () => {
    expect(toRoadblock({ ...row, photo: 77 }).image).toBe(SITE_IMAGES[0]);
  });
});

describe("currentStatus: an upcoming closure starts by itself on its start date", () => {
  const rb = toRoadblock({ ...row, status: "scheduled" });

  test("the evening before, it is still upcoming", () => {
    expect(currentStatus(rb, Date.parse("2027-01-04T23:59:00+08:00")).status).toBe("scheduled");
  });

  test("from midnight in Malaysia it is active", () => {
    expect(currentStatus(rb, Date.parse("2027-01-05T00:00:00+08:00")).status).toBe("active");
  });

  test("one saved as active is still upcoming when its start date has not come: the road is open", () => {
    const early = { ...toRoadblock(row), status: "active" as const };
    expect(currentStatus(early, Date.parse("2027-01-04T23:59:00+08:00")).status).toBe("scheduled");
    expect(currentStatus(early, Date.parse("2027-01-05T00:00:00+08:00")).status).toBe("active");
  });

  test("a completed one never becomes active again", () => {
    expect(currentStatus({ ...rb, status: "completed" }, Date.parse("2027-01-06T00:00:00+08:00")).status).toBe("completed");
  });
});

/** A new roadblock after the server's check, the way the post action gets it. */
function checkedRoadblock(roadblock: Roadblock) {
  const parsed = parseRoadblockChanges(roadblockChangesField([{ id: "chg-1", kind: "add", at: "", roadblock }]));
  if (!parsed.ok || parsed.changes[0].kind !== "add") throw new Error(parsed.ok ? "expected a new roadblock" : parsed.message);
  return parsed.changes[0].roadblock;
}

describe("saving a new roadblock", () => {
  /** What the admin has on the canvas: the same roadblock, before the database gave it an id. */
  const drawn: Roadblock = { ...toRoadblock(row), id: "rb-draft" };
  const sent = () => toRoadblockPayload(checkedRoadblock(drawn));

  test("map points are sent longitude first, days in Malaysia time, and the photo as a number", () => {
    expect(sent()).toEqual({
      road: "Jalan Sultan Azlan Shah",
      area_id: "sungai-nibong",
      pin: { type: "Point", coordinates: [100.3012, 5.344] },
      closure: "partial",
      modes: ["car", "motorcycle"],
      radius_m: 300,
      status: "active",
      start_date: "2027-01-05",
      end_date: "2027-02-05",
      closes_at: "22:00",
      reopens_at: "06:00",
      phase_index: 2,
      description: "Lane closures for bored piling.",
      detour_note: "Expect delays.",
      detour_path: { type: "LineString", coordinates: [[100.3, 5.343], [100.302, 5.345]] },
      detour_roads: ["Jalan Tengku Kudin"],
      photo: 1,
      segments: [
        { kind: "partial", road: "Jalan Sultan Azlan Shah", path: { type: "LineString", coordinates: [[100.301, 5.3438], [100.3015, 5.3443]] }, modes: ["car"] },
        { kind: "partial", road: "", path: { type: "LineString", coordinates: [[100.3015, 5.3443], [100.302, 5.3445]] }, modes: null },
      ],
    });
  });

  test("saved and read again, the public sees exactly what the admin drew", () => {
    const { segments, ...columns } = sent();
    const saved: RoadblockRow = {
      ...columns,
      id: row.id,
      updated_at: row.updated_at,
      closes_at: `${columns.closes_at}:00`,
      reopens_at: `${columns.reopens_at}:00`,
      roadblock_segments: segments.map((s, i) => ({ ...s, id: `s${i + 1}` })),
    };
    expect(toRoadblock(saved)).toEqual({ ...drawn, id: row.id });
  });

  test("a start picked at 1 AM in Malaysia keeps that day, although it is still yesterday in UTC", () => {
    const early = { ...drawn, startDate: "2027-01-04T17:00:00.000Z" };
    expect(toRoadblockPayload(checkedRoadblock(early)).start_date).toBe(malaysiaDay(early.startDate));
    expect(malaysiaDay(early.startDate)).toBe("2027-01-05");
  });
});

describe("readRoadblockFeed", () => {
  const now = Date.parse("2027-01-10T12:00:00+08:00");

  test("gives the list, with upcoming closures that have started shown as active", async () => {
    const feed = await readRoadblockFeed(async () => [toRoadblock({ ...row, status: "scheduled" })], now);
    expect(feed.status).toBe("ok");
    expect(feed.readAt).toBe(now);
    expect(feed.status === "ok" && feed.roadblocks[0].status).toBe("active");
  });

  test("says 'failed' when the database can't be reached, never an empty list", async () => {
    const log = console.error;
    console.error = () => {};
    const feed = await readRoadblockFeed(async () => { throw new Error("no connection"); }, now);
    console.error = log;
    expect(feed).toEqual({ status: "failed", readAt: now });
  });
});

const removedRow: PastRoadblockRow = {
  ...row,
  archive_reason: "removed",
  archived_at: "2026-12-27T04:00:00.5+00:00",
  archived_by_name: "Admin D",
};

describe("past roadblocks (admins only)", () => {
  test("a row says why it came off the map, when, and who did it", () => {
    expect(toPastRoadblock(removedRow)).toEqual({
      roadblock: toRoadblock(row),
      reason: "removed",
      at: "2026-12-27T04:00:00.500Z",
      by: "Admin D",
    });
  });

  test("an upcoming closure whose start date has come would come back as active, so it shows as active", async () => {
    const past = toPastRoadblock({ ...removedRow, status: "scheduled" });
    const feed = await readPastRoadblockFeed(async () => [past], Date.parse("2027-01-10T00:00:00Z"));
    expect(feed.status === "ok" && feed.past[0].roadblock.status).toBe("active");
  });

  test("says 'failed' when they can't be read, never an empty list", async () => {
    const quiet = console.error;
    console.error = () => {};
    const feed = await readPastRoadblockFeed(async () => { throw new Error("offline"); }, 5);
    console.error = quiet;
    expect(feed).toEqual({ status: "failed", readAt: 5 });
  });
});

describe("toChangePayload: what the database function publish_post gets for each kind", () => {
  const checked = checkedRoadblock(toRoadblock(row));

  test("add has the details and no id", () => {
    expect(toChangePayload({ kind: "add", roadblock: checked })).toEqual({ kind: "add", roadblock: toRoadblockPayload(checked) });
  });

  test.each(["edit", "done", "restore"] as const)("%s has the id and the details", (kind) => {
    expect(toChangePayload({ kind, id: row.id, roadblock: checked })).toEqual({ kind, id: row.id, roadblock: toRoadblockPayload(checked) });
  });

  test("remove has only the id", () => {
    expect(toChangePayload({ kind: "remove", id: row.id })).toEqual({ kind: "remove", id: row.id });
  });
});

describe("staleChangeMessage: another admin changed the same roadblock first", () => {
  const remove: RoadblockChange = { kind: "remove", id: "a" };
  const restore = { kind: "restore", id: "b" } as RoadblockChange;
  const onMap = (id: string, road: string) => ({ id, road, archive_reason: null });
  const past = (id: string, road: string) => ({ id, road, archive_reason: "removed" });

  test("names the road that is already off the map", () => {
    const text = staleChangeMessage([remove, restore], [past("a", "Jalan Tengah"), past("b", "Jalan Mayang Pasir")]);
    expect(text).toContain("Jalan Tengah is already off the public map");
    expect(text).not.toContain("Jalan Mayang Pasir");
    expect(text).toContain("Undo");
  });

  test("names the road that is already back on the map", () => {
    expect(staleChangeMessage([restore], [onMap("b", "Jalan Mayang Pasir")])).toContain("Jalan Mayang Pasir is already on the public map");
  });

  test("still explains it when we can't tell which road it was", () => {
    expect(staleChangeMessage([remove], [])).toContain("one of these roadblocks");
  });
});
