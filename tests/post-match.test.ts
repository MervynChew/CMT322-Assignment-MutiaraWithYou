import { describe, expect, test } from "bun:test";
import { AREAS } from "@/lib/areas";
import { areasFor, matchProblem, postedRoadblocks, suggestedPeriod, type PostedRoadblock } from "@/lib/post-match";
import { malaysiaDayEnd, malaysiaMidnight } from "@/lib/time";
import type { PendingChange, Roadblock } from "@/lib/types";

// The announcements of a post must fit its roadblocks: the same location, and dates that cover all the
// closed days. The same days are fine, and so is earlier or later.
const duaBlock: PostedRoadblock = { areaId: "sungai-dua", days: { start: "2026-12-30", end: "2027-01-03" } };
const nibongBlock: PostedRoadblock = { areaId: "sungai-nibong", days: { start: "2027-01-10", end: "2027-02-05" } };
const reopened: PostedRoadblock = { areaId: "gelugor", days: null };
const notice = { areaIds: ["sungai-dua"], periodStart: "2026-12-30", periodEnd: "2027-01-03" };

describe("postedRoadblocks: what the receipt's changes mean for the announcement", () => {
  const rb = { id: "a", areaId: "sungai-dua", status: "active", startDate: malaysiaMidnight("2026-12-30"), endDate: malaysiaDayEnd("2027-01-03") } as Roadblock;
  const change = (kind: PendingChange["kind"], roadblock = rb) => ({ id: "c", kind, at: "", roadblock, before: rb }) as PendingChange;

  test.each(["add", "edit", "restore"] as const)("%s: the road is closed, so its days count (Malaysia time)", (kind) => {
    expect(postedRoadblocks([change(kind)])).toEqual([duaBlock]);
  });

  test.each(["done", "remove"] as const)("%s: the road opens, so only the location counts", (kind) => {
    expect(postedRoadblocks([change(kind)])).toEqual([{ areaId: "sungai-dua", days: null }]);
  });

  test("finished works that are still on the map close no road either", () => {
    expect(postedRoadblocks([change("edit", { ...rb, status: "completed" })])[0].days).toBeNull();
  });
});

describe("areasFor: the location follows the roadblocks", () => {
  test("filled in before the admin picks anything", () => {
    expect(areasFor(undefined, [nibongBlock, duaBlock])).toEqual(["sungai-dua", "sungai-nibong"]);
  });

  test("the admin can take one off, but can't add another place", () => {
    expect(areasFor(["sungai-dua"], [nibongBlock, duaBlock])).toEqual(["sungai-dua"]);
    expect(areasFor(["sungai-dua", "jelutong"], [duaBlock])).toEqual(["sungai-dua"]);
  });

  test("an old choice that does not fit any more is replaced, also 'all areas'", () => {
    expect(areasFor(["jelutong"], [duaBlock])).toEqual(["sungai-dua"]);
    expect(areasFor([], [duaBlock])).toEqual(["sungai-dua"]);
  });

  test("everything taken off stays off: the form asks for a location", () => {
    expect(areasFor(null, [duaBlock])).toBeNull();
  });

  test("without roadblocks the admin picks freely", () => {
    expect(areasFor(undefined, [])).toBeNull();
    expect(areasFor([], [])).toEqual([]);
    expect(areasFor(["jelutong"], [])).toEqual(["jelutong"]);
  });
});

describe("suggestedPeriod: dates filled in", () => {
  test("exactly the days of the roadblock", () => {
    expect(suggestedPeriod([duaBlock], ["sungai-dua"], "2026-12-27")).toEqual({ start: "2026-12-30", end: "2027-01-03" });
  });

  test("two roadblocks: from the first closed day to the last one", () => {
    expect(suggestedPeriod([nibongBlock, duaBlock], ["sungai-dua", "sungai-nibong"], "2026-12-27")).toEqual({ start: "2026-12-30", end: "2027-02-05" });
  });

  test("only roadblocks in the picked location count", () => {
    expect(suggestedPeriod([nibongBlock, duaBlock], ["sungai-nibong"], "2026-12-27")).toEqual({ start: "2027-01-10", end: "2027-02-05" });
  });

  test("an overdue roadblock: the notice must not be over already", () => {
    expect(suggestedPeriod([duaBlock], ["sungai-dua"], "2027-01-20")).toEqual({ start: "2026-12-30", end: "2027-01-20" });
  });

  test("nothing to suggest when the road opens again, or without roadblocks", () => {
    expect(suggestedPeriod([reopened], ["gelugor"], "2026-12-27")).toBeNull();
    expect(suggestedPeriod([], null, "2026-12-27")).toBeNull();
  });
});

describe("matchProblem: does an announcement fit the roadblocks of its post?", () => {
  test("what the form fills in is fine: exactly the same days as the roadblock", () => {
    expect(matchProblem(notice, [duaBlock])).toBeNull();
  });

  test.each<[string, Partial<typeof notice>]>([
    ["starting earlier", { periodStart: "2026-12-20" }],
    ["ending later", { periodEnd: "2027-01-10" }],
    ["both", { periodStart: "2026-12-29", periodEnd: "2027-01-04" }],
  ])("%s is fine too", (_label, patch) => {
    expect(matchProblem({ ...notice, ...patch }, [duaBlock])).toBeNull();
  });

  test.each<[string, Partial<typeof notice>, string, string]>([
    ["another location", { areaIds: ["jelutong"] }, "areaIds", "Sungai Dua"],
    ["one right and one wrong location", { areaIds: ["sungai-dua", "jelutong"] }, "areaIds", "Sungai Dua"],
    ["all areas", { areaIds: [] }, "areaIds", "Sungai Dua"],
    ["starting inside the closed days", { periodStart: "2026-12-31" }, "period", "on or before the day the roadblock starts (30 Dec 2026)"],
    ["ending inside the closed days", { periodEnd: "2027-01-02" }, "period", "on or after the day the roadblock ends (3 Jan 2027)"],
    ["no dates", { periodStart: null as never, periodEnd: null as never }, "period", "on or before the day the roadblock starts"],
    ["no end date", { periodEnd: null as never }, "period", "on or after the day the roadblock ends"],
  ])("%s is refused", (_label, patch, field, text) => {
    const problem = matchProblem({ ...notice, ...patch }, [duaBlock]);
    expect(problem?.field as string).toBe(field);
    expect(problem?.message).toContain(text);
  });

  test("when a road opens again, the dates are free but the location is not", () => {
    expect(matchProblem({ areaIds: ["gelugor"], periodStart: null, periodEnd: null }, [reopened])).toBeNull();
    expect(matchProblem({ areaIds: ["jelutong"], periodStart: null, periodEnd: null }, [reopened])?.field).toBe("areaIds");
  });

  test("a post without roadblocks has no such rule", () => {
    expect(matchProblem({ areaIds: [], periodStart: null, periodEnd: null }, [])).toBeNull();
  });

  test("'all areas' is fine when there is a roadblock in every area", () => {
    const everywhere = AREAS.map((a) => ({ areaId: a.id, days: null }));
    expect(matchProblem({ areaIds: [], periodStart: null, periodEnd: null }, everywhere)).toBeNull();
  });
});
