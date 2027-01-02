import { beforeEach, describe, expect, test } from "bun:test";
import type { Announcement, ArchivedRoadblock, Roadblock, Viewer } from "@/lib/types";

// The store saves a few screen settings in the browser. There is no browser here, so give it a place to write.
const saved = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => saved.get(key) ?? null,
  setItem: (key: string, value: string) => void saved.set(key, value),
  removeItem: (key: string) => void saved.delete(key),
} as Storage;
const { applyPending, useStore } = await import("@/store/useStore");

// The screen keeps a copy of the server's roadblock list, only to draw it.
const rb = (id: string) => ({ id, road: `Jalan ${id}` }) as Roadblock;
const first = useStore.getInitialState();
const state = () => useStore.getState();

beforeEach(() => useStore.setState(first, true));

describe("showRoadblocks: the server's list arrives on the screen", () => {
  test("before it arrives, the screen knows it is still loading (it must not say 'no roadblocks')", () => {
    expect(state().roadblocksStatus).toBe("loading");
    expect(state().roadblocks).toEqual([]);
  });

  test("shows the list", () => {
    state().showRoadblocks({ status: "ok", readAt: 10, roadblocks: [rb("a")] });
    expect(state().roadblocksStatus).toBe("ok");
    expect(state().roadblocks.map((r) => r.id)).toEqual(["a"]);
  });

  test("a page we visited earlier can't put its older list back", () => {
    state().showRoadblocks({ status: "ok", readAt: 20, roadblocks: [rb("new")] });
    state().showRoadblocks({ status: "ok", readAt: 10, roadblocks: [] });
    expect(state().roadblocks.map((r) => r.id)).toEqual(["new"]);
  });

  test("says 'failed' when there is no list to show", () => {
    state().showRoadblocks({ status: "failed", readAt: 10 });
    expect(state().roadblocksStatus).toBe("failed");
  });

  test("keeps the list it already has when a later read fails", () => {
    state().showRoadblocks({ status: "ok", readAt: 10, roadblocks: [rb("a")] });
    state().showRoadblocks({ status: "failed", readAt: 20 });
    expect(state().roadblocksStatus).toBe("ok");
    expect(state().roadblocks.map((r) => r.id)).toEqual(["a"]);
  });

  test("shows the list when it arrives after a failure", () => {
    state().showRoadblocks({ status: "failed", readAt: 10 });
    state().showRoadblocks({ status: "ok", readAt: 20, roadblocks: [rb("a")] });
    expect(state().roadblocksStatus).toBe("ok");
  });
});

describe("needsAnnouncement: the switch that reminds the admin to add an announcement", () => {
  test("is on at the start", () => {
    expect(state().needsAnnouncement).toBe(true);
  });

  test("the admin can turn it off", () => {
    state().setNeedsAnnouncement(false);
    expect(state().needsAnnouncement).toBe(false);
  });

  test("is on again after a post", () => {
    state().setNeedsAnnouncement(false);
    state().markPosted([], []);
    expect(state().needsAnnouncement).toBe(true);
  });

  test("is on again after Clear", () => {
    state().setNeedsAnnouncement(false);
    state().clearChanges();
    expect(state().needsAnnouncement).toBe(true);
  });

  test("is never saved in the browser, so a new visit starts with it on", () => {
    state().setNeedsAnnouncement(false);
    expect([...saved.values()].join()).not.toContain("needsAnnouncement");
  });
});

describe("markPosted: after the server saved a post", () => {
  const notice = { title: "Notice", body: "", priority: "info", areaIds: [] } as Omit<Announcement, "id" | "date" | "author">;

  test("takes what was posted off the receipt, and keeps drafts added while it was on its way", () => {
    state().queueChange({ kind: "add", roadblock: rb("one") });
    state().queueAnnouncement(notice);
    const changes = state().pendingChanges.map((c) => c.id);
    const announcements = state().pendingAnnouncements.map((a) => a.id);
    state().queueChange({ kind: "add", roadblock: rb("two") });
    state().queueAnnouncement({ ...notice, title: "Later" });

    state().markPosted(changes, announcements);
    expect(state().pendingChanges.map((c) => c.roadblock.id)).toEqual(["two"]);
    expect(state().pendingAnnouncements.map((a) => a.title)).toEqual(["Later"]);
  });

  test("does not put the roadblock on the map itself: the real one comes from the database", () => {
    state().queueChange({ kind: "add", roadblock: rb("one") });
    state().markPosted(state().pendingChanges.map((c) => c.id), []);
    expect(state().roadblocks).toEqual([]);
  });
});

describe("queueChange: nothing gets on the receipt with a drawn line outside its blocked zone", () => {
  // An older roadblock: the circle is 330 m, but the detour goes about 613 m from the pin.
  const old = {
    ...rb("a"), lat: 5.4, lng: 100.3, radiusM: 330,
    detourRoute: { path: [{ lat: 5.4, lng: 100.3 }, { lat: 5.4 + 613 / 111_195, lng: 100.3 }], roads: [], lengthM: 613 },
  } as Roadblock;
  const queuedRadius = () => state().pendingChanges.map((c) => c.roadblock.radiusM);

  test.each(["edit", "done"] as const)("%s: the circle grows to cover it", (kind) => {
    state().showRoadblocks({ status: "ok", readAt: 10, roadblocks: [old] });
    state().queueChange({ kind, roadblock: old });
    expect(queuedRadius()).toEqual([620]);
  });

  test("add, and then a change to it", () => {
    state().queueChange({ kind: "add", roadblock: old });
    state().queueChange({ kind: "edit", roadblock: { ...old, radiusM: 100 } });
    expect(queuedRadius()).toEqual([620]);
  });

  test("restore from the past list, where the admin never sees the form", () => {
    state().showPastRoadblocks({ status: "ok", readAt: 10, past: [{ roadblock: old, reason: "removed", at: "", by: "" }] });
    state().queueChange({ kind: "restore", roadblock: old });
    expect(queuedRadius()).toEqual([620]);
  });
});

describe("past roadblocks: only for admins", () => {
  const past = (id: string): ArchivedRoadblock => ({ roadblock: rb(id), reason: "removed", at: "2026-12-27T04:00:00.000Z", by: "Admin D" });
  const person = (role: "public" | "admin") => ({ role, id: "u1", name: "Someone", email: "s@test.invalid", phone: "", memberSince: null, notifications: {}, followedAreas: [] }) as unknown as Viewer;

  test("until they arrive, the screen knows they are still loading", () => {
    expect(state().archiveStatus).toBe("loading");
  });

  test("shows the list, and an older one can't replace it", () => {
    state().showPastRoadblocks({ status: "ok", readAt: 20, past: [past("a")] });
    state().showPastRoadblocks({ status: "ok", readAt: 10, past: [] });
    expect(state().archiveStatus).toBe("ok");
    expect(state().archive.map((a) => a.roadblock.id)).toEqual(["a"]);
  });

  test("a later failure keeps the list; a first failure says so", () => {
    state().showPastRoadblocks({ status: "failed", readAt: 10 });
    expect(state().archiveStatus).toBe("failed");
    state().showPastRoadblocks({ status: "ok", readAt: 20, past: [past("a")] });
    state().showPastRoadblocks({ status: "failed", readAt: 30 });
    expect(state().archiveStatus).toBe("ok");
    expect(state().archive).toHaveLength(1);
  });

  test("they leave the screen when the admin signs out", () => {
    state().setViewer(person("admin"));
    state().showPastRoadblocks({ status: "ok", readAt: 20, past: [past("a")] });
    state().setViewer({ role: "guest" });
    expect(state().archive).toEqual([]);
    expect(state().archiveStatus).toBe("loading");
  });

  test("they stay while the admin moves between pages", () => {
    state().setViewer(person("admin"));
    state().showPastRoadblocks({ status: "ok", readAt: 20, past: [past("a")] });
    state().setViewer(person("admin"));
    expect(state().archive).toHaveLength(1);
  });

  test("restore takes the place of an old change to it that can't be posted any more", () => {
    // We queued an edit; then another admin removed that roadblock, and the new lists arrived.
    state().showRoadblocks({ status: "ok", readAt: 10, roadblocks: [rb("a")] });
    state().queueChange({ kind: "edit", roadblock: rb("a") });
    state().showRoadblocks({ status: "ok", readAt: 20, roadblocks: [] });
    state().showPastRoadblocks({ status: "ok", readAt: 20, past: [past("a")] });
    state().queueChange({ kind: "restore", roadblock: rb("a") });
    expect(state().pendingChanges.map((c) => c.kind)).toEqual(["restore"]);
  });

  test("a roadblock that is already back is drawn once, not twice", () => {
    const restore = { id: "chg", kind: "restore" as const, at: "", roadblock: rb("a") };
    expect(applyPending([rb("a"), rb("b")], [restore]).map((r) => r.id).sort()).toEqual(["a", "b"]);
  });
});

describe("no sample data is left", () => {
  test("a fresh screen has no roadblocks or people", () => {
    expect(first.roadblocks).toEqual([]);
    expect(first.archive).toEqual([]);
    expect(first.users).toEqual([]);
  });

  test("the store keeps no list of recent activity of its own: the real one comes from the database", () => {
    expect(first).not.toHaveProperty("activity");
  });

  test("the store never holds citizen reports: they have names and emails, and come from the server for each visit", () => {
    expect(Object.keys(first).filter((key) => /report/i.test(key)).sort()).toEqual(["reportCounts", "reportCountsReadAt", "showReportCounts"]);
  });
});

describe("showReportCounts: how many reports each roadblock has", () => {
  test("unknown until the numbers arrive, so the map never says '0 reports' by mistake", () => {
    expect(state().reportCounts).toBeNull();
    state().showReportCounts({ status: "failed", readAt: 1 });
    expect(state().reportCounts).toBeNull();
  });

  test("a newer answer replaces an older one, never the other way", () => {
    state().showReportCounts({ status: "ok", readAt: 2, counts: { a: 2 } });
    state().showReportCounts({ status: "ok", readAt: 1, counts: { a: 1 } });
    expect(state().reportCounts).toEqual({ a: 2 });
    state().showReportCounts({ status: "failed", readAt: 3 });
    expect(state().reportCounts).toEqual({ a: 2 }); // a little old is better than nothing
    state().showReportCounts({ status: "ok", readAt: 4, counts: {} });
    expect(state().reportCounts).toEqual({});
  });
});
