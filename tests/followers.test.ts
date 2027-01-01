import { describe, expect, test } from "bun:test";
import { AREAS } from "@/lib/areas";
import { followerBars, readFollowers, toFollowerCounts } from "@/lib/data/follower-feed";

/** What the database function follower_counts gives back. */
const none = Object.fromEntries(AREAS.map((a) => [a.id, 0]));
const answer = { people: 2, areas: { ...none, jelutong: 2, gelugor: 1 } };

describe("toFollowerCounts: the answer of the database in our shape", () => {
  test("the total is the number of people, not the sum of the areas", () => {
    expect(toFollowerCounts(answer)).toEqual({ people: 2, byArea: { ...none, jelutong: 2, gelugor: 1 } });
  });

  test.each([
    ["nothing", null],
    ["no total", { areas: none }],
    ["no areas", { people: 2 }],
    ["an area without a number", { people: 2, areas: { ...none, jelutong: "many" } }],
    ["a number below zero", { people: -1, areas: none }],
  ])("refuses %s, so the screen never shows a wrong number", (_what, raw) => {
    expect(() => toFollowerCounts(raw)).toThrow();
  });

  test("an area that is missing in the answer is an error, not a 0", () => {
    const withoutJelutong = Object.fromEntries(Object.entries(answer.areas).filter(([id]) => id !== "jelutong"));
    expect(() => toFollowerCounts({ people: 2, areas: withoutJelutong })).toThrow();
  });
});

describe("followerBars: the bars on the dashboard", () => {
  test("all areas by name, the most followed first", () => {
    const bars = followerBars(toFollowerCounts(answer));
    expect(bars).toHaveLength(AREAS.length);
    expect(bars.slice(0, 2)).toEqual([{ label: "Jelutong", value: 2 }, { label: "Gelugor", value: 1 }]);
  });

  test("areas with the same number keep the order of the LRT line", () => {
    const bars = followerBars(toFollowerCounts({ people: 0, areas: none }));
    expect(bars.map((b) => b.label)).toEqual(AREAS.map((a) => a.name));
  });
});

describe("readFollowers", () => {
  test("gives the numbers, or says that it failed, and never logs details", async () => {
    const counts = toFollowerCounts(answer);
    expect(await readFollowers(async () => counts)).toEqual({ status: "ok", counts });

    const lines: unknown[] = [];
    const log = console.error;
    console.error = (...line) => void lines.push(line);
    try {
      expect(await readFollowers(async () => { throw new Error("citizen-a@example.com"); })).toEqual({ status: "failed" });
    } finally {
      console.error = log;
    }
    expect(lines).toHaveLength(1);
    expect(JSON.stringify(lines)).not.toContain("citizen-a");
  });
});

test("the made-up subscriber numbers are gone", async () => {
  expect(await Bun.file("src/lib/mock-data.ts").text()).not.toContain("SUBSCRIBER_COUNTS");
});
