import { describe, expect, test } from "bun:test";
import { stationEditorProblem } from "@/lib/auth/admin-access";
import { readStationFeed, toNetwork, type StationLinkRow, type StationRow } from "@/lib/data/station-feed";
import { COMPLETED_STAGE, openingText, routeFact, stageFill, stageText, STATION_STAGES } from "@/lib/stations";
import type { StationLink, Viewer } from "@/lib/types";
import { NOTIFICATION_DEFAULTS } from "@/lib/validation/notifications";
import { parseStationUpdate } from "@/lib/validation/station";

const migration = async (name: string) => {
  const files = [...new Bun.Glob(`supabase/migrations/*_${name}.sql`).scanSync(".")];
  expect(files).toHaveLength(1);
  return Bun.file(files[0]).text();
};

describe("the stations in the database", () => {
  test("every station that was made has a place on the map", async () => {
    const created = (await migration("create_stations")).split("insert into public.stations")[1].split(";")[0];
    const placed = (await migration("station_places_and_line")).split("update public.stations")[1].split(";")[0];
    const codes = (sql: string) => [...sql.matchAll(/\('([A-Z]\d\d)',/g)].map((m) => m[1]);
    expect(codes(created)).toHaveLength(22);
    expect(codes(placed)).toEqual(codes(created));
  });

  test("the app and the database have the same last stage", async () => {
    expect(STATION_STAGES[COMPLETED_STAGE]).toBe("Completed");
    expect(COMPLETED_STAGE).toBe(STATION_STAGES.length - 1);
    expect(await migration("station_stages")).toContain(`stage between 0 and ${COMPLETED_STAGE}`);
  });
});

describe("routeFact: the real sentence under a station's name", () => {
  const links: StationLink[] = [
    { from: "S31", to: "S30", route: "sea", path: [] },
    { from: "S30", to: "S19", route: "sea", path: [] },
    { from: "S20", to: "S19", route: "main", path: [] },
    { from: "S19", to: "S18", route: "main", path: [] },
  ];

  test("a station on the sea link says when that part is planned to start", () => {
    expect(routeFact(links, "S31")).toContain("2027");
    expect(routeFact(links, "S30")).toContain("2027");
  });

  test("every other station, with Macallum, is on the main line that is being built", () => {
    for (const code of ["S20", "S19", "S18"]) expect(routeFact(links, code)).toContain("January 2025");
  });
});

describe("openingText: when a station opens", () => {
  test("the whole line has one published date", () => {
    expect(openingText({ openingUnknown: false })).toBe("December 2031");
  });

  test("a station without a published date says so", () => {
    expect(openingText({ openingUnknown: true })).toBe("Not announced");
  });
});

describe("how a stage is shown", () => {
  test("the stages are counted without Completed, which is the end and not a stage of work", () => {
    expect(stageText(0)).toBe("Stage 1 of 5: Site Preparation");
    expect(stageText(1)).toBe("Stage 2 of 5: Foundation Works");
    expect(stageText(4)).toBe("Stage 5 of 5: Testing and Trial Runs");
    expect(stageText(COMPLETED_STAGE)).toBe("Completed, ready to operate");
  });

  test("the ring grows with every stage, and only Completed fills it", () => {
    const fills = STATION_STAGES.map((_, stage) => stageFill(stage));
    expect(fills[0]).toBeGreaterThan(0);
    for (let i = 1; i < fills.length; i++) expect(fills[i]).toBeGreaterThan(fills[i - 1]);
    expect(fills[COMPLETED_STAGE - 1]).toBeLessThan(100);
    expect(fills[COMPLETED_STAGE]).toBe(100);
  });
});

describe("parseStationUpdate: what an admin may save", () => {
  test("accepts every stage, from the first one to Completed", () => {
    for (const stage of STATION_STAGES.keys()) {
      expect(parseStationUpdate({ code: "S18", stage })).toEqual({ ok: true, data: { code: "S18", stage } });
    }
  });

  test("accepts null: take the update away again", () => {
    expect(parseStationUpdate({ code: "S18", stage: null })).toEqual({ ok: true, data: { code: "S18", stage: null } });
  });

  test.each([
    ["a stage after the last one", 6],
    ["a stage below the first", -1],
    ["half a stage", 1.5],
    ["not a number", Number.NaN],
    ["a word", "1"],
    ["a missing stage (that must not clear the station)", undefined],
  ])("refuses %s", (_label, stage) => {
    expect(parseStationUpdate({ code: "S18", stage })).toEqual({ ok: false, message: "Choose a stage." });
  });

  test.each([
    ["a code that no station can have", { code: "s18", stage: 1 }],
    ["a code with something added", { code: "S18 or true", stage: 1 }],
    ["no station", { stage: 1 }],
    ["a list of stations", { code: ["S18"], stage: 1 }],
    ["nothing at all", null],
  ])("refuses %s", (_label, bad) => {
    expect(parseStationUpdate(bad)).toEqual({ ok: false, message: "We couldn't save this station. Try again." });
  });

  test("lets the database decide whether the station exists, so a new one needs no new code", () => {
    expect(parseStationUpdate({ code: "S01", stage: 1 }).ok).toBe(true);
  });

  test("drops extra fields, so nobody can send who changed it or when, or a percentage", () => {
    const r = parseStationUpdate({ code: "S18", stage: 1, progress: 45, updated_by: "x", updated_at: "2020-01-01" });
    expect(r).toEqual({ ok: true, data: { code: "S18", stage: 1 } });
  });
});

describe("stationEditorProblem: who may update a station", () => {
  const person = { id: "some-id", name: "Aisyah", email: "a@example.com", phone: "", memberSince: null, notifications: NOTIFICATION_DEFAULTS, followedAreas: [] };
  const citizen: Viewer = { role: "public", ...person };
  const admin: Viewer = { role: "admin", ...person };

  test("a guest and a citizen are refused", () => {
    expect(stationEditorProblem({ role: "guest" }, "not-admin")).toBe("Your session has ended. Sign in again.");
    expect(stationEditorProblem(citizen, "not-admin")).toBe("Only admins can update a station.");
  });

  test("an admin must have typed the 6-digit code", () => {
    expect(stationEditorProblem(admin, "enter-code")).toBe("Finish two-step sign-in first, then try again.");
    expect(stationEditorProblem(admin, "setup-2fa")).toBe("Finish two-step sign-in first, then try again.");
    expect(stationEditorProblem(admin, "ok")).toBeNull();
  });
});

describe("reading the stations from the database", () => {
  const row = (r: Partial<StationRow>): StationRow => ({
    code: "S18",
    name: "Bandar Sri Pinang",
    location: { type: "Point", coordinates: [100.329001, 5.402163] },
    nearby: [],
    interchange: false,
    depot: false,
    provisional: false,
    opening_unknown: false,
    stage: 1,
    updated_at: "2026-12-28T02:00:00+00:00",
    ...r,
  });
  const link: StationLinkRow = { from_station: "S18", to_station: "S17", route: "main", path: { type: "LineString", coordinates: [[100.329, 5.402], [100.324, 5.396]] } };
  const first = (r: Partial<StationRow>) => toNetwork([row(r)], []).stations[0];

  test("a row becomes a station, with the latitude first, as the map wants it", () => {
    expect(first({})).toEqual({
      code: "S18",
      name: "Bandar Sri Pinang",
      lat: 5.402163,
      lng: 100.329001,
      nearby: [],
      interchange: false,
      depot: false,
      provisional: false,
      openingUnknown: false,
      update: { stage: 1, updatedAt: "2026-12-28T02:00:00.000Z" },
    });
  });

  test("a piece of line becomes a list of points", () => {
    expect(toNetwork([row({})], [link]).links).toEqual([{ from: "S18", to: "S17", route: "main", path: [{ lat: 5.402, lng: 100.329 }, { lat: 5.396, lng: 100.324 }] }]);
  });

  test("the first stage is saved as 0, and that is a real update", () => {
    expect(first({ stage: 0 }).update?.stage).toBe(0);
  });

  test("a station without a stage has no update, even after someone cleared it", () => {
    expect(first({ stage: null, updated_at: null }).update).toBeUndefined();
    expect(first({ stage: null }).update).toBeUndefined();
  });

  test("a station we add to the database later shows up without new code", () => {
    expect(toNetwork([row({}), row({ code: "S01", name: "New station" })], []).stations.map((s) => s.name)).toEqual(["Bandar Sri Pinang", "New station"]);
  });

  test("no stations at all is a problem, not an empty line", () => {
    expect(() => toNetwork([], [])).toThrow();
  });

  test("a database problem gives 'failed' instead of an empty list or a crash", async () => {
    const log = console.error;
    console.error = () => {};
    try {
      expect(await readStationFeed(() => Promise.reject(new Error("down")))).toEqual({ status: "failed" });
    } finally {
      console.error = log;
    }
    const network = toNetwork([row({})], [link]);
    expect(await readStationFeed(async () => network)).toEqual({ status: "ok", ...network });
  });
});
