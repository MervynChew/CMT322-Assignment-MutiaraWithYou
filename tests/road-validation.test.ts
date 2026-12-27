import { describe, expect, test } from "bun:test";
import { adminToolProblem } from "@/lib/auth/admin-access";
import type { Viewer } from "@/lib/types";
import { NOTIFICATION_DEFAULTS } from "@/lib/validation/notifications";
import { followsDirectly, MAX_SNAP_M, roadClickProblem, SHORT_LINK_M, staysOnClickedRoads } from "@/lib/road-snap";
import { MAX_ALTERNATIVES, roadLegSchema, roadPointSchema } from "@/lib/validation/road";

// The admin's drawing tool sends map clicks to our server, and our server asks the road map service.
// Anyone can call a Server Action without our page, so the server checks every point again.
const georgeTown = { lat: 5.4141, lng: 100.3288 };
const nextClick = { lat: 5.4152, lng: 100.3301 };

describe("roadPointSchema: one clicked point on the map", () => {
  test("a point in Penang is accepted", () => {
    expect(roadPointSchema.parse(georgeTown)).toEqual(georgeTown);
  });

  test("a point outside Penang is refused (our tool only draws Penang roads)", () => {
    const kualaLumpur = { lat: 3.139, lng: 101.6869 };
    const result = roadPointSchema.safeParse(kualaLumpur);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("That point is outside Penang.");
  });

  test("numbers that are not real places are refused", () => {
    expect(roadPointSchema.safeParse({ lat: Number.NaN, lng: 100.3 }).success).toBe(false);
    expect(roadPointSchema.safeParse({ lat: 5.4, lng: Number.POSITIVE_INFINITY }).success).toBe(false);
    expect(roadPointSchema.safeParse({ lat: "5.4", lng: "100.3" }).success).toBe(false);
    expect(roadPointSchema.safeParse({ lat: 5.4 }).success).toBe(false);
    expect(roadPointSchema.safeParse(null).success).toBe(false);
  });

  test("extra fields are dropped, so only lat and lng reach the road service", () => {
    expect(roadPointSchema.parse({ ...georgeTown, url: "https://evil.example" })).toEqual(georgeTown);
  });
});

describe("roadLegSchema: the last point and the new click, to join along the road", () => {
  test("both points are needed; other road spots near the click are optional", () => {
    expect(roadLegSchema.parse({ from: georgeTown, to: nextClick })).toEqual({ from: georgeTown, to: nextClick, alternatives: [] });
    expect(roadLegSchema.safeParse({ from: georgeTown }).success).toBe(false);
  });

  test(`at most ${MAX_ALTERNATIVES} other road spots, and all of them in Penang`, () => {
    const four = Array.from({ length: 4 }, () => georgeTown);
    expect(roadLegSchema.parse({ from: georgeTown, to: nextClick, alternatives: four }).alternatives).toHaveLength(4);
    expect(roadLegSchema.safeParse({ from: georgeTown, to: nextClick, alternatives: [...four, georgeTown] }).success).toBe(false);
    expect(roadLegSchema.safeParse({ from: georgeTown, to: nextClick, alternatives: [{ lat: 1.35, lng: 103.82 }] }).success).toBe(false);
  });
});

describe("followsDirectly: does the road go straight from the last click to the new one?", () => {
  // The line follows the road between two clicks, but never a different way round.
  test("a road that bends a little between the two clicks is followed", () => {
    expect(followsDirectly(100, 100)).toBe(true);
    expect(followsDirectly(100, 140)).toBe(true);
    expect(followsDirectly(400, 590)).toBe(true);
  });

  test("a road that goes round a block (a turn the admin did not click) is refused", () => {
    expect(followsDirectly(100, 200)).toBe(false);
    expect(followsDirectly(400, 700)).toBe(false);
  });

  test("two clicks close together allow a small bend", () => {
    expect(followsDirectly(20, 85)).toBe(true);
    expect(followsDirectly(20, 100)).toBe(false);
  });
});

describe("staysOnClickedRoads: the line between two clicks never goes onto another street", () => {
  // The road service lists the way as steps, one per road. The first step is the road under the
  // last click, and the last step is the road under the new click. Any other street means the
  // computer chose a way round, so the admin must click that street first.
  const step = (name: string, distance: number) => ({ name, distance });

  test("one road from click to click is allowed", () => {
    expect(staysOnClickedRoads([step("Jalan Burma", 320), step("Jalan Burma", 0)])).toBe(true);
  });

  test("the road under the last click, then the road under the new click, is allowed", () => {
    // The road changes name, or the admin clicked just round the corner onto the next road.
    expect(staysOnClickedRoads([step("Jalan Burma", 200), step("Jalan Transfer", 150), step("Jalan Transfer", 0)])).toBe(true);
  });

  test("a third street in between is refused, so the computer never picks the way", () => {
    const viaSideStreet = [step("Jalan Burma", 120), step("Lorong Selamat", 90), step("Jalan Transfer", 200), step("Jalan Transfer", 0)];
    expect(staysOnClickedRoads(viaSideStreet)).toBe(false);
  });

  test(`a link of ${SHORT_LINK_M} m or less at a junction does not count as another street`, () => {
    expect(staysOnClickedRoads([step("Jalan Burma", 200), step("Lorong Selamat", SHORT_LINK_M), step("Jalan Burma", 150), step("Jalan Burma", 0)])).toBe(true);
    expect(staysOnClickedRoads([step("Jalan Burma", 200), step("Lorong Selamat", SHORT_LINK_M + 1), step("Jalan Burma", 150), step("Jalan Burma", 0)])).toBe(false);
  });

  test("names are compared without extra spaces", () => {
    expect(staysOnClickedRoads([step(" Jalan Burma ", 100), step("Jalan Burma", 0)])).toBe(true);
  });

  test("no steps at all is refused, because we can't tell which road it uses", () => {
    expect(staysOnClickedRoads([])).toBe(false);
  });
});

describe("roadClickProblem: is the click on a road, not on a building?", () => {
  // The road service measures from the middle of the road, so a click on the road surface is only a few metres away.
  test(`a click up to ${MAX_SNAP_M} m from the middle of a road is on the road`, () => {
    expect(roadClickProblem(0)).toBeNull();
    expect(roadClickProblem(12)).toBeNull();
    expect(roadClickProblem(20)).toBeNull();
  });

  test("a click further away is refused, saying how far the road is", () => {
    expect(roadClickProblem(21)).not.toBeNull();
    expect(roadClickProblem(26.4)).toBe(
      "That point isn't on a road (26 m from the nearest road). Click on the road itself, not on a building or open land.",
    );
  });

  test("a click with no road anywhere near is refused", () => {
    expect(roadClickProblem(null)).toBe("That point isn't on a road. Click on the road itself, not on a building or open land.");
  });
});

describe("adminToolProblem: who may use the road drawing tool", () => {
  const citizen: Viewer = { role: "public", id: "citizen-id", name: "Aisyah", email: "a@example.com", phone: "", memberSince: null, notifications: NOTIFICATION_DEFAULTS, followedAreas: [] };
  const admin: Viewer = { role: "admin", id: "admin-id", name: "Ops", email: "o@example.com", phone: "", memberSince: null, notifications: NOTIFICATION_DEFAULTS, followedAreas: [] };

  test("a guest is refused", () => {
    expect(adminToolProblem({ role: "guest" }, "not-admin")).toBe("Your session has ended. Sign in again.");
  });

  test("a citizen is refused, even when signed in", () => {
    expect(adminToolProblem(citizen, "not-admin")).toBe("Only admins can draw on the map.");
  });

  test("an admin who has not typed the 6-digit code is refused", () => {
    expect(adminToolProblem(admin, "enter-code")).toBe("Finish two-step sign-in first, then try again.");
    expect(adminToolProblem(admin, "setup-2fa")).toBe("Finish two-step sign-in first, then try again.");
  });

  test("an admin who passed two-step sign-in may use it", () => {
    expect(adminToolProblem(admin, "ok")).toBeNull();
  });
});
