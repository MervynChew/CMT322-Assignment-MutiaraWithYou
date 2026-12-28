import { describe, expect, test } from "bun:test";
import { DEFAULT_RADIUS_M } from "@/components/modules/gov/closure-presets";
import { RADIUS_MAX, RADIUS_MIN } from "@/lib/blocked-zone";
import { SITE_IMAGES, TRAVEL_MODES } from "@/lib/mock-data";
import { ROADBLOCK_PHASES } from "@/lib/roadblock-phases";
import { PENANG_BOX } from "@/lib/validation/road";
import { DESCRIPTION_MAX, DETOUR_NOTE_MAX, MAX_DETOUR_ROADS, MAX_LINE_POINTS, ROAD_MAX } from "@/lib/validation/roadblock";

// Some limits are written twice: in the app, for a friendly message, and in the database, as the last
// lock. These tests read the migration file and fail if one of the two changes without the other.
const sql = await Bun.file("supabase/migrations/20261227103034_create_roadblocks.sql").text();
// The rules that changed later: five phases, and a description that may not be empty.
const [phasesFile] = new Bun.Glob("*_roadblock_phases.sql").scanSync("supabase/migrations");
const phasesSql = phasesFile ? await Bun.file(`supabase/migrations/${phasesFile}`).text() : "";

describe("the app and the database use the same roadblock limits", () => {
  test("the box around Penang, longitude first", () => {
    const box = sql.match(/st_makeenvelope\(([\d., ]+), 4326\)/)?.[1].split(",").map(Number);
    expect(box).toEqual([PENANG_BOX.west, PENANG_BOX.south, PENANG_BOX.east, PENANG_BOX.north]);
  });

  test("the size of the blocked zone", () => {
    expect(sql).toContain(`radius_m between ${RADIUS_MIN} and ${RADIUS_MAX}`);
    expect(DEFAULT_RADIUS_M).toBeGreaterThanOrEqual(RADIUS_MIN);
  });

  test("how long the texts and lines can be", () => {
    expect(sql).toContain(`char_length(road) between 3 and ${ROAD_MAX}`);
    expect(sql).toContain(`char_length(road) <= ${ROAD_MAX}`);
    expect(sql).toContain(`char_length(description) <= ${DESCRIPTION_MAX}`);
    expect(sql).toContain(`char_length(detour_note) <= ${DETOUR_NOTE_MAX}`);
    expect(sql).toContain(`st_npoints(detour_path) <= ${MAX_LINE_POINTS}`);
    expect(sql).toContain(`st_npoints(path) <= ${MAX_LINE_POINTS}`);
    expect(sql).toContain(`cardinality(detour_roads) <= ${MAX_DETOUR_ROADS}`);
  });

  test("the site photos fit in the database's photo number", () => {
    const max = Number(sql.match(/photo between 0 and (\d+)/)?.[1]);
    expect(SITE_IMAGES.length - 1).toBeLessThanOrEqual(max);
  });

  test("the phases", () => {
    expect(phasesSql).toContain(`phase_index between 0 and ${ROADBLOCK_PHASES.length - 1}`);
  });

  test("a description that is not empty", () => {
    expect(phasesSql).toContain("check (description ~ '\\S')");
  });

  test("the kinds of traffic", () => {
    const known = [...sql.matchAll(/modes @> array\['(\w+)'\]/g)].map((m) => m[1]);
    expect(known).toEqual(TRAVEL_MODES.map((m) => m.value));
  });
});
