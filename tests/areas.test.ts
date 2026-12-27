import { describe, expect, test } from "bun:test";
import { AREAS, areaText, toggleArea } from "@/lib/areas";
import { buildSeed, PLACES } from "@/lib/mock-data";
import type { Viewer } from "@/lib/types";
import { ADMINS_DO_NOT_FOLLOW, areaFollowProblem, areaFollowSchema, followedAreasFromRow } from "@/lib/validation/area";
import { NOTIFICATION_DEFAULTS } from "@/lib/validation/notifications";

const ids = AREAS.map((a) => a.id);

/** The rows the migration puts into public.areas: [id, name, sort_order]. */
async function areasInMigration() {
  const files = [...new Bun.Glob("supabase/migrations/*_create_areas.sql").scanSync(".")];
  expect(files).toHaveLength(1);
  const sql = await Bun.file(files[0]).text();
  const rows = sql.slice(sql.indexOf("insert into public.areas")).split(";")[0];
  return [...rows.matchAll(/\('([^']+)',\s*'([^']+)',\s*(\d+)\)/g)].map(([, id, name, order]) => [id, name, Number(order)]);
}

describe("the area list", () => {
  test("the app and the database have the same areas, names and order", async () => {
    expect(await areasInMigration()).toEqual(AREAS.map((a, i) => [a.id, a.name, i + 1]));
  });

  test("there are 11 areas, each with its own id and name", () => {
    expect(AREAS).toHaveLength(11);
    expect(new Set(ids).size).toBe(11);
    expect(new Set(AREAS.map((a) => a.name)).size).toBe(11);
  });

  test("every sample roadblock belongs to an area in the list", () => {
    const seed = buildSeed(0);
    const used = [...seed.roadblocks, ...seed.archive.map((a) => a.roadblock)].map((r) => r.areaId);
    expect(used.filter((id) => !ids.includes(id))).toEqual([]);
  });

  test("people can still find Komtar and Penang Sentral in the map search after the areas were renamed", () => {
    expect(PLACES.find((p) => p.name === "Komtar")?.area).toBe("George Town");
    expect(PLACES.find((p) => p.name === "Penang Sentral")?.area).toBe("Butterworth");
  });
});

describe("areaText: the location people read on an announcement", () => {
  test("no area ids means the notice is for all areas", () => {
    expect(areaText([])).toBe("All areas");
  });

  test("shows the names, not the codes", () => {
    expect(areaText(["george-town"])).toBe("George Town");
    expect(areaText(["jelutong", "bayan-baru"])).toBe("Jelutong, Bayan Baru");
  });

  test("on a small card a long list is cut short, with how many more", () => {
    expect(areaText(["jelutong", "gelugor", "sungai-dua", "queensbay"], 2)).toBe("Jelutong, Gelugor +2");
    expect(areaText(["jelutong", "gelugor"], 2)).toBe("Jelutong, Gelugor");
  });
});

describe("toggleArea: tapping an area in the location picker", () => {
  test("the first tap picks that area", () => {
    expect(toggleArea(null, "jelutong")).toEqual(["jelutong"]);
  });

  test("another tap adds a second area; tapping it again takes it off", () => {
    expect(toggleArea(["jelutong"], "gelugor")).toEqual(["jelutong", "gelugor"]);
    expect(toggleArea(["jelutong", "gelugor"], "gelugor")).toEqual(["jelutong"]);
  });

  test("taking off the last one means nothing is picked, never 'all areas' by accident", () => {
    expect(toggleArea(["jelutong"], "jelutong")).toBeNull();
  });

  test("tapping one area while 'All areas' is on picks only that area", () => {
    expect(toggleArea([], "jelutong")).toEqual(["jelutong"]);
  });
});

describe("areaFollowSchema", () => {
  test("accepts an area from the list, on or off", () => {
    expect(areaFollowSchema.safeParse({ areaId: "jelutong", follow: true }).success).toBe(true);
    expect(areaFollowSchema.safeParse({ areaId: "george-town", follow: false }).success).toBe(true);
  });

  test.each([
    ["an area that does not exist", { areaId: "kuala-lumpur", follow: true }],
    ["an empty area", { areaId: "", follow: true }],
    ["a missing area", { follow: true }],
    ["a list instead of one area", { areaId: ["jelutong"], follow: true }],
    ["a word instead of on/off", { areaId: "jelutong", follow: "yes" }],
    ["nothing at all", null],
  ])("refuses %s", (_label, input) => {
    expect(areaFollowSchema.safeParse(input).success).toBe(false);
  });

  test("drops a user id, so nobody can follow an area for someone else", () => {
    const parsed = areaFollowSchema.parse({ areaId: "jelutong", follow: true, user_id: "someone-else" });
    expect(parsed).toEqual({ areaId: "jelutong", follow: true });
  });
});

describe("areaFollowProblem", () => {
  const person = { id: "some-id", name: "Aisyah", email: "a@example.com", phone: "", memberSince: null, notifications: NOTIFICATION_DEFAULTS, followedAreas: [] };
  const citizen: Viewer = { role: "public", ...person };
  const admin: Viewer = { role: "admin", ...person };

  test("a citizen may follow areas", () => {
    expect(areaFollowProblem(citizen)).toBeNull();
  });

  test("a guest is asked to sign in again", () => {
    expect(areaFollowProblem({ role: "guest" })).toContain("Sign in");
  });

  test("an admin may not follow areas", () => {
    expect(areaFollowProblem(admin)).toBe(ADMINS_DO_NOT_FOLLOW);
  });
});

describe("followedAreasFromRow", () => {
  test("reads the area ids that came with the profile row", () => {
    const row = { full_name: "Aisyah", area_subscriptions: [{ area_id: "jelutong" }, { area_id: "gelugor" }] };
    expect(followedAreasFromRow(row)).toEqual(["jelutong", "gelugor"]);
  });

  test("a new account follows nothing", () => {
    expect(followedAreasFromRow({ area_subscriptions: [] })).toEqual([]);
  });

  test.each([
    ["a row read without the areas", { full_name: "Aisyah" }],
    ["no row", null],
    ["an odd value", { area_subscriptions: "jelutong" }],
  ])("%s gives an empty list instead of an error", (_label, row) => {
    expect(followedAreasFromRow(row)).toEqual([]);
  });

  test("an area this version of the app does not know is left out", () => {
    const row = { area_subscriptions: [{ area_id: "new-area" }, { area_id: "jelutong" }] };
    expect(followedAreasFromRow(row)).toEqual(["jelutong"]);
  });
});
