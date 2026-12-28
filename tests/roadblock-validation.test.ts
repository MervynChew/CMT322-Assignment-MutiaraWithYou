import { describe, expect, test } from "bun:test";
import { SITE_IMAGES } from "@/lib/mock-data";
import { malaysiaDayEnd, malaysiaMidnight } from "@/lib/time";
import type { PendingChange, Roadblock } from "@/lib/types";
import { MAX_POST_ROADBLOCKS, parseRoadblockChanges, roadblockChangesField, roadblockProblem } from "@/lib/validation/roadblock";

// The server's check of the roadblocks in one post. The admin's form uses the same rules, but anyone
// can call a Server Action without our form, so the server must refuse bad input on its own.
const good: Roadblock = {
  id: "rb-draft",
  road: "Jalan Sultan Azlan Shah",
  areaId: "sungai-nibong",
  lat: 5.344,
  lng: 100.3012,
  closure: "partial",
  modes: ["car", "motorcycle"],
  radiusM: 300,
  status: "active",
  startDate: malaysiaMidnight("2027-01-05"),
  endDate: malaysiaDayEnd("2027-02-05"),
  dailyWindow: { start: "22:00", end: "06:00" },
  phaseIndex: 2,
  description: "Lane closures for bored piling.",
  detour: "",
  image: SITE_IMAGES[2],
  lastUpdated: "2026-12-27T00:00:00.000Z",
};
const line = [{ lat: 5.344, lng: 100.3012 }, { lat: 5.345, lng: 100.3015 }];
const segment = { id: "s1", kind: "full" as const, road: "Jalan Sultan Azlan Shah", path: line, lengthM: 115 };

const add = (roadblock: Roadblock): PendingChange => ({ id: "chg-1", kind: "add", at: "", roadblock });
const send = (...roadblocks: Roadblock[]) => parseRoadblockChanges(roadblockChangesField(roadblocks.map(add)));
/** The JSON text the browser would send, with something changed by hand (as an attacker could). */
const tampered = (patch: object, change: object = {}) => {
  const [first] = JSON.parse(roadblockChangesField([add(good)]));
  return parseRoadblockChanges(JSON.stringify([{ ...first, ...change, roadblock: { ...first.roadblock, ...patch } }]));
};
const message = (r: ReturnType<typeof parseRoadblockChanges>) => (r.ok ? "accepted" : r.message);
/** The checked details of the first roadblock (a "remove" has none). */
const details = (r: ReturnType<typeof parseRoadblockChanges>) => {
  if (!r.ok || r.changes[0].kind === "remove") throw new Error("expected an accepted roadblock with details");
  return r.changes[0].roadblock;
};

describe("a good roadblock", () => {
  test("is accepted", () => {
    expect(message(send(good))).toBe("accepted");
    expect(roadblockProblem(good)).toBeNull();
  });

  test("a post without roadblocks is fine", () => {
    expect(parseRoadblockChanges("[]")).toEqual({ ok: true, changes: [] });
  });

  test("a one-day closure is fine", () => {
    expect(roadblockProblem({ ...good, endDate: malaysiaDayEnd("2027-01-05") })).toBeNull();
  });

  test("spaces around the texts are taken off, and the traffic list is in our own order", () => {
    const parsed = send({ ...good, road: "  Jalan Tengah  ", modes: ["pedestrian", "car"] });
    expect(details(parsed).road).toBe("Jalan Tengah");
    expect(details(parsed).modes).toEqual(["car", "pedestrian"]);
  });

  test("drawn stretches decide whether it is a full closure", () => {
    const parsed = send({ ...good, closure: "partial", dailyWindow: undefined, segments: [segment] });
    expect(details(parsed).closure).toBe("full");
  });

  test("fields we do not know never get through, such as who made it", () => {
    const parsed = tampered({ created_by: "someone-else", archive_reason: "done" });
    expect(Object.keys(details(parsed))).not.toContain("created_by");
    expect(Object.keys(details(parsed))).not.toContain("archive_reason");
  });

  test("a closure that begins later is saved with the first phase, so it opens as just started", () => {
    expect(details(send({ ...good, status: "scheduled", phaseIndex: 3 })).phaseIndex).toBe(0);
    expect(details(send({ ...good, status: "active", phaseIndex: 3 })).phaseIndex).toBe(3);
  });
});

describe("the admin's form refuses", () => {
  test.each<[string, Partial<Roadblock>, string]>([
    ["no road name", { road: "  " }, "Enter the road name."],
    ["a very long road name", { road: "J".repeat(121) }, "120 characters"],
    ["an area that does not exist", { areaId: "kuala-lumpur" }, "Pick an area"],
    ["nobody blocked", { modes: [] }, "who is blocked"],
    ["a pin outside Penang", { lat: 3.139, lng: 101.6869 }, "outside Penang"],
    ["an end before the start", { endDate: malaysiaDayEnd("2027-01-04") }, "End date"],
    ["a year typed wrong", { startDate: "0202-01-05T00:00:00.000Z" }, "real start date"],
    ["the same closing and reopening time", { dailyWindow: { start: "08:00", end: "08:00" } }, "daily hours"],
    ["a blocked zone that is too big", { radiusM: 5000 }, "1.0 km"],
    ["no reason for the closure", { description: " \n " }, "why the road is closed"],
    ["a very long description", { description: "a".repeat(1001) }, "1,000 characters"],
    ["a very long detour note", { detour: "a".repeat(501) }, "500 characters"],
    ["a drawn stretch outside the blocked zone", { segments: [{ ...segment, path: [line[0], { lat: 5.35, lng: 100.3012 }] }] }, "blocked zone"],
    ["a stretch with one point", { segments: [{ ...segment, path: [line[0]] }] }, "at least two points"],
    ["a detour on a road it fully closes", { dailyWindow: undefined, segments: [segment], detourRoute: { path: line, roads: [], lengthM: 115 } }, "fully closes"],
    ["a detour outside the blocked zone", { detourRoute: { path: [line[0], { lat: 5.348, lng: 100.3012 }], roads: [], lengthM: 445 } }, "outside the blocked zone (300 m)"],
    ["a detour too far for any blocked zone", { radiusM: 1000, detourRoute: { path: [line[0], { lat: 5.36, lng: 100.3012 }], roads: [], lengthM: 1780 } }, "at most 1.0 km"],
  ])("%s", (_label, patch, text) => {
    expect(roadblockProblem({ ...good, ...patch })).toContain(text);
    // The server says the same, and which roadblock it is about.
    expect(message(send({ ...good, ...patch }))).toContain(text);
  });
});

describe("the server refuses input our form would never send", () => {
  test.each<[string, object]>([
    ["an unknown kind of closure", { closure: "blocked" }],
    ["an unknown status", { status: "hidden" }],
    ["unknown traffic", { modes: ["car", "tank"] }],
    ["a phase that does not exist", { phaseIndex: 5 }],
    ["a photo that does not exist", { photo: SITE_IMAGES.length }],
    ["a link instead of a photo number", { photo: "https://example.com/x.jpg" }],
    ["text instead of a place", { lat: "5.344" }],
    ["a time that does not exist", { dailyWindow: { start: "25:00", end: "06:00" } }],
    ["a day that does not exist", { startDay: "2027-02-30" }],
    ["a line with too many points", { segments: [{ kind: "full", road: "", path: Array(2001).fill(line[0]) }] }],
  ])("%s", (_label, patch) => {
    expect(tampered(patch).ok).toBe(false);
  });

  test.each<[string, FormDataEntryValue | null]>([
    ["nothing", null],
    ["text that is not JSON", "{oops"],
    ["one thing instead of a list", '{"kind":"add"}'],
    ["a file", new File(["[]"], "roadblocks.json")],
    ["far too much text", `[${" ".repeat(400_000)}]`],
  ])("%s", (_label, raw) => {
    expect(parseRoadblockChanges(raw).ok).toBe(false);
  });

  test("too many roadblocks in one post", () => {
    const many = Array.from({ length: MAX_POST_ROADBLOCKS + 1 }, () => good);
    expect(message(send(...many))).toContain(`${MAX_POST_ROADBLOCKS}`);
  });
});

describe("one bad roadblock stops the whole post", () => {
  test("and the message says which road it is", () => {
    const bad = { ...good, road: "Jalan Tengah", radiusM: 5000 };
    expect(message(send(good, bad))).toStartWith("Jalan Tengah: ");
  });
});

describe("changing a roadblock that is already saved", () => {
  const id = "5f0c2b1e-9a77-4d3e-8c1a-2b6f0e4d9a10";
  const saved: Roadblock = { ...good, id };
  const done: Roadblock = { ...saved, status: "completed", phaseIndex: 4 };
  const queued = {
    edit: { id: "chg-1", kind: "edit", at: "", roadblock: saved, before: saved },
    done: { id: "chg-2", kind: "done", at: "", roadblock: done, before: saved },
    restore: { id: "chg-3", kind: "restore", at: "", roadblock: saved },
    remove: { id: "chg-4", kind: "remove", at: "", roadblock: saved },
  } satisfies Record<string, PendingChange>;
  const post = (...changes: PendingChange[]) => parseRoadblockChanges(roadblockChangesField(changes));

  test.each(["edit", "done", "restore"] as const)("%s sends which roadblock it is, with its details", (kind) => {
    const parsed = post(queued[kind]);
    expect(parsed.ok && parsed.changes[0]).toMatchObject({ kind, id, roadblock: { road: good.road } });
  });

  test("remove sends only which roadblock it is", () => {
    expect(post(queued.remove)).toEqual({ ok: true, changes: [{ kind: "remove", id }] });
  });

  test("a new roadblock sends no id: the database makes it", () => {
    const parsed = tampered({}, { id });
    expect(parsed.ok && Object.keys(parsed.changes[0])).toEqual(["kind", "roadblock"]);
  });

  test("several kinds of change fit in one post, in the order the admin made them", () => {
    const parsed = post(queued.remove, add(good), queued.edit);
    expect(parsed.ok && parsed.changes.map((c) => c.kind)).toEqual(["remove", "add", "edit"]);
  });

  test("an edit follows the same rules as a new roadblock, and the message names the road", () => {
    expect(message(post({ ...queued.edit, roadblock: { ...saved, radiusM: 5000 } }))).toStartWith(`${good.road}: The blocked zone`);
  });

  test("only finished works can be marked as done", () => {
    expect(message(post({ ...queued.done, roadblock: saved }))).toContain("Finished");
  });

  test.each<[string, object]>([
    ["an edit without an id", { kind: "edit" }],
    ["an id that is not an id", { kind: "edit", id: "1 or 1=1" }],
    ["a remove without an id", { kind: "remove" }],
    ["a kind of change we do not know", { kind: "delete", id }],
  ])("%s is refused", (_label, change) => {
    const parsed = tampered({}, change);
    expect(parsed.ok).toBe(false);
    // Our own words, not the ones of the checking library.
    expect(message(parsed)).toContain("Refresh the page");
  });
});
