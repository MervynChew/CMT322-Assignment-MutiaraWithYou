import { describe, expect, test } from "bun:test";
import { announcementRows, lifecycle, type AnnouncementFilters } from "@/lib/announcement-table";
import { nextSort, pageOf } from "@/lib/table";
import type { Announcement } from "@/lib/types";

// The announcements table and the reports table share the same sorting and page rules.
const now = Date.parse("2026-12-27T04:00:00Z");
const notice = (id: string, more: Partial<Announcement>): Announcement => ({
  id,
  title: `Notice ${id}`,
  body: "Details",
  date: "2026-12-20T00:00:00Z",
  priority: "info",
  author: "Mutiara Line Ops",
  areaIds: [],
  ...more,
});

const oldInfo = notice("old-info", { title: "Bayan Lepas works", date: "2026-12-01T00:00:00Z", periodStart: "2026-12-01T00:00:00Z", periodEnd: "2026-12-05T00:00:00Z" });
const urgent = notice("urgent", { title: "Coast road closed", date: "2026-12-10T00:00:00Z", priority: "urgent" });
const upcoming = notice("upcoming", { title: "Airport lane shift", date: "2026-12-26T00:00:00Z", priority: "important", periodStart: "2027-01-05T00:00:00Z", body: "Near the AIRPORT" });
const all = [oldInfo, urgent, upcoming];

const show = (f: Partial<AnnouncementFilters>, at: number | null = now) =>
  announcementRows(all, { q: "", priority: "all", life: "all", sort: { key: "date", dir: "desc" }, ...f }, at).map((a) => a.id);

describe("lifecycle: is the notice running, still to come, or over?", () => {
  test("no period: active from the time it was posted", () => expect(lifecycle(urgent, now)).toBe("active"));
  test("starts next month: upcoming", () => expect(lifecycle(upcoming, now)).toBe("upcoming"));
  test("ended weeks ago: expired", () => expect(lifecycle(oldInfo, now)).toBe("expired"));
  test("the last day still counts as active", () => {
    const lastDay = notice("x", { periodStart: "2026-12-20T00:00:00Z", periodEnd: "2026-12-27T00:00:00Z" });
    expect(lifecycle(lastDay, now)).toBe("active");
  });
});

describe("announcementRows: what the admin's table shows", () => {
  test("newest first at the start", () => expect(show({})).toEqual(["upcoming", "urgent", "old-info"]));
  test("oldest first when the arrow is turned", () => expect(show({ sort: { key: "date", dir: "asc" } })).toEqual(["old-info", "urgent", "upcoming"]));
  test("title from A to Z", () => expect(show({ sort: { key: "title", dir: "asc" } })).toEqual(["upcoming", "old-info", "urgent"]));
  test("priority: urgent, important, info (not the alphabet)", () =>
    expect(show({ sort: { key: "priority", dir: "desc" } })).toEqual(["urgent", "upcoming", "old-info"]));
  test("status: active, upcoming, expired", () => expect(show({ sort: { key: "status", dir: "desc" } })).toEqual(["urgent", "upcoming", "old-info"]));

  test("same priority: the newest is first in both directions", () => {
    const pair = [notice("older", { date: "2026-12-01T00:00:00Z" }), notice("newer", { date: "2026-12-02T00:00:00Z" })];
    for (const dir of ["asc", "desc"] as const) {
      const rows = announcementRows(pair, { q: "", priority: "all", life: "all", sort: { key: "priority", dir } }, now);
      expect(rows.map((a) => a.id)).toEqual(["newer", "older"]);
    }
  });

  test("the search looks in the title and the text, in any letter case", () => {
    expect(show({ q: "  coast " })).toEqual(["urgent"]);
    expect(show({ q: "airport" })).toEqual(["upcoming"]);
    expect(show({ q: "nothing like this" })).toEqual([]);
  });
  test("priority and status filters work together", () => {
    expect(show({ priority: "urgent", life: "active" })).toEqual(["urgent"]);
    expect(show({ priority: "urgent", life: "expired" })).toEqual([]);
  });
  test("before the browser knows the time, no status is guessed", () => {
    expect(show({ life: "active" }, null)).toEqual([]);
    expect(show({}, null)).toHaveLength(3);
  });
  test("the list from the server is not changed", () => {
    show({ sort: { key: "title", dir: "asc" } });
    expect(all.map((a) => a.id)).toEqual(["old-info", "urgent", "upcoming"]);
  });
});

describe("nextSort: a click on a column header", () => {
  test("a new column starts with the largest first", () => expect(nextSort({ key: "date", dir: "asc" }, "title")).toEqual({ key: "title", dir: "desc" }));
  test("the same column turns the arrow", () => {
    expect(nextSort({ key: "date", dir: "desc" }, "date")).toEqual({ key: "date", dir: "asc" });
    expect(nextSort({ key: "date", dir: "asc" }, "date")).toEqual({ key: "date", dir: "desc" });
  });
});

describe("pageOf: 8 rows on each page", () => {
  const rows = Array.from({ length: 17 }, (_, i) => i);
  test("17 rows are 3 pages, and the last one has 1 row", () => {
    expect(pageOf(rows, 0)).toEqual({ rows: rows.slice(0, 8), page: 0, pages: 3 });
    expect(pageOf(rows, 2)).toEqual({ rows: [16], page: 2, pages: 3 });
  });
  test("exactly 8 rows are 1 page", () => expect(pageOf(rows.slice(0, 8), 0).pages).toBe(1));
  test("deleting the last row of page 3 falls back to page 2", () => expect(pageOf(rows.slice(0, 16), 2)).toMatchObject({ page: 1, pages: 2 }));
  test("no rows: still page 1 of 1", () => expect(pageOf([], 0)).toEqual({ rows: [], page: 0, pages: 1 }));
});
