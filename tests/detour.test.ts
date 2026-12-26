import { describe, expect, test } from "bun:test";
import {
  closedOverlapM,
  DETOUR_MAX_M,
  DETOUR_REACH_M,
  detourChange,
  detourEnds,
  detourFocusPoints,
  detourLabel,
  detourLengthProblem,
  detourProblem,
  detourReach,
  detourReachProblem,
  detourRoadNames,
  showsDetour,
} from "@/lib/detour";
import type { ClosureSegment, DetourRoute, LatLng, Roadblock } from "@/lib/types";

// Near George Town, 0.001° of longitude is about 111 m and 0.001° of latitude about 110 m.
const pin: LatLng = { lat: 5.4, lng: 100.3 };

/** A road closed from west to east, about 550 m long, running through the pin. */
const fullStretch: ClosureSegment = {
  id: "seg-full",
  kind: "full",
  road: "Jalan Masjid Negeri",
  path: [
    { lat: 5.4, lng: 100.2975 },
    { lat: 5.4, lng: 100.3025 },
  ],
  lengthM: 553,
};
const partialStretch: ClosureSegment = { ...fullStretch, id: "seg-partial", kind: "partial" };

function roadblock(extra: Partial<Roadblock> = {}): Roadblock {
  return {
    ...pin,
    id: "rb-1",
    road: "Jalan Masjid Negeri",
    areaId: "george-town",
    closure: "full",
    modes: ["car", "motorcycle"],
    radiusM: 300,
    status: "active",
    startDate: "2026-12-01T00:00:00.000Z",
    endDate: "2027-01-31T00:00:00.000Z",
    phaseIndex: 0,
    description: "",
    detour: "",
    image: "",
    lastUpdated: "2026-12-26T00:00:00.000Z",
    ...extra,
  };
}

const detour: DetourRoute = {
  path: [
    { lat: 5.4, lng: 100.296 },
    { lat: 5.403, lng: 100.296 },
    { lat: 5.403, lng: 100.304 },
    { lat: 5.4, lng: 100.304 },
  ],
  roads: ["Jalan Air Itam", "Jalan Scotland"],
  lengthM: 1580,
};

describe("detourRoadNames: the roads a driver follows, from the road under each click", () => {
  test("clicks on the same road in a row count once, in the order they were clicked", () => {
    expect(detourRoadNames(["Jalan Air Itam", "Jalan Air Itam", "Jalan Scotland", " Jalan Scotland ", "Jalan Utama"])).toEqual([
      "Jalan Air Itam",
      "Jalan Scotland",
      "Jalan Utama",
    ]);
  });

  test("one click that landed on a side street does not split a road in two", () => {
    // The third click was at a junction and the road service named the cross street.
    expect(detourRoadNames(["Jalan Scotland", "Jalan Scotland", "Lorong Kecil", "Jalan Scotland", "Jalan Utama"])).toEqual([
      "Jalan Scotland",
      "Jalan Utama",
    ]);
  });

  test("two clicks on a road mean the detour really uses it", () => {
    expect(detourRoadNames(["Jalan A", "Lorong B", "Lorong B", "Jalan A"])).toEqual(["Jalan A", "Lorong B", "Jalan A"]);
  });

  test("roads with no name are left out", () => {
    expect(detourRoadNames(["", "Jalan A", "", "Jalan B"])).toEqual(["Jalan A", "Jalan B"]);
    expect(detourRoadNames([])).toEqual([]);
  });
});

describe("detourLabel: the short text for the map and the card", () => {
  test("lists the roads with arrows", () => {
    expect(detourLabel(["Jalan Air Itam", "Jalan Scotland"])).toBe("via Jalan Air Itam → Jalan Scotland");
  });

  test("shows at most four roads, then how many more", () => {
    expect(detourLabel(["A", "B", "C", "D", "E", "F"])).toBe("via A → B → C → D +2 more");
  });

  test("with no named roads it says local roads", () => {
    expect(detourLabel([])).toBe("via local roads");
  });
});

describe("detourEnds: the start and end dots", () => {
  test("names the first and last road", () => {
    expect(detourEnds(detour)).toEqual({
      start: { lat: 5.4, lng: 100.296 },
      end: { lat: 5.4, lng: 100.304 },
      startLabel: "Detour starts on Jalan Air Itam",
      endLabel: "Detour ends on Jalan Scotland",
    });
  });

  test("without road names the labels still make sense", () => {
    const ends = detourEnds({ ...detour, roads: [] });
    expect(ends.startLabel).toBe("Detour starts here");
    expect(ends.endLabel).toBe("Detour ends here");
  });
});

describe("detour limits while the admin draws", () => {
  test("detourReach is how far the detour gets from the pin, in metres", () => {
    expect(detourReach(pin, [pin])).toBe(0);
    expect(Math.round(detourReach(pin, [pin, { lat: 5.42, lng: 100.3 }]) / 100)).toBe(22); // about 2.2 km
  });

  test(`the detour must stay within ${DETOUR_REACH_M} m of the pin`, () => {
    expect(detourReachProblem(pin, detour.path)).toBeNull();
    const far = [...detour.path, { lat: 5.42, lng: 100.3 }]; // about 2.2 km north
    expect(detourReachProblem(pin, far)).toBe(
      "A detour must stay within 2.0 km of the roadblock pin. That point is 2.2 km away. Click closer to the pin.",
    );
  });

  test(`the whole detour can be at most ${DETOUR_MAX_M} m`, () => {
    expect(detourLengthProblem(6000)).toBeNull();
    expect(detourLengthProblem(8000)).toBeNull();
    expect(detourLengthProblem(8100)).toBe("A detour can be at most 8.0 km long. Finish here, or draw a shorter way round.");
  });
});

describe("closedOverlapM: how much of the detour runs on a fully closed stretch", () => {
  test("driving along the closed road counts", () => {
    const along = [
      { lat: 5.40005, lng: 100.299 },
      { lat: 5.40005, lng: 100.301 },
    ];
    expect(closedOverlapM(along, [fullStretch])).toBeGreaterThan(200);
  });

  test("crossing the closed road at a junction is fine", () => {
    const across = [
      { lat: 5.399, lng: 100.3 },
      { lat: 5.401, lng: 100.3 },
    ];
    expect(closedOverlapM(across, [fullStretch])).toBeLessThan(40);
  });

  test("a parallel street 50 m away is fine", () => {
    const parallel = [
      { lat: 5.40045, lng: 100.299 },
      { lat: 5.40045, lng: 100.301 },
    ];
    expect(closedOverlapM(parallel, [fullStretch])).toBe(0);
  });

  test("a partly closed road (some lanes open) may be used", () => {
    const along = [
      { lat: 5.40005, lng: 100.299 },
      { lat: 5.40005, lng: 100.301 },
    ];
    expect(closedOverlapM(along, [partialStretch])).toBe(0);
    expect(closedOverlapM(along, undefined)).toBe(0);
  });
});

describe("detourProblem: may this roadblock be saved with its detour?", () => {
  test("no detour, or a detour around the closure, is fine", () => {
    expect(detourProblem(roadblock())).toBeNull();
    expect(detourProblem(roadblock({ segments: [fullStretch], detourRoute: detour }))).toBeNull();
  });

  test("a detour along a road this roadblock fully closes is refused", () => {
    const onClosedRoad: DetourRoute = { ...detour, path: [{ lat: 5.40005, lng: 100.299 }, { lat: 5.40005, lng: 100.302 }] };
    expect(detourProblem(roadblock({ segments: [fullStretch], detourRoute: onClosedRoad }))).toBe(
      "The detour uses a road this roadblock fully closes. Redraw the detour, or make that stretch a partial block.",
    );
    expect(detourProblem(roadblock({ segments: [partialStretch], detourRoute: onClosedRoad }))).toBeNull();
  });

  test("a detour more than 2 km from the pin is refused (for example after the pin was moved)", () => {
    expect(detourProblem(roadblock({ lat: 5.43, detourRoute: detour }))).toBe(
      "The detour goes more than 2.0 km from the pin. Move the pin back, or redraw the detour.",
    );
  });
});

describe("detourChange: the line on the audit receipt", () => {
  test("a new detour", () => {
    expect(detourChange(undefined, detour)).toBe("Detour drawn: via Jalan Air Itam → Jalan Scotland (1.6 km)");
  });

  test("a different detour", () => {
    const other: DetourRoute = { path: [pin, { lat: 5.401, lng: 100.3 }], roads: ["Lebuh Pantai"], lengthM: 900 };
    expect(detourChange(detour, other)).toBe("Detour changed: via Lebuh Pantai (900 m)");
  });

  test("a removed detour", () => {
    expect(detourChange(detour, undefined)).toBe("Detour removed");
  });

  test("nothing changed", () => {
    expect(detourChange(undefined, undefined)).toBeNull();
    expect(detourChange(detour, { ...detour, path: detour.path.map((p) => ({ ...p })) })).toBeNull();
  });
});

describe("showsDetour and detourFocusPoints: the public map", () => {
  test("an active or scheduled roadblock shows its detour; a completed one does not", () => {
    expect(showsDetour(roadblock({ detourRoute: detour }))).toBe(true);
    expect(showsDetour(roadblock({ status: "scheduled", detourRoute: detour }))).toBe(true);
    expect(showsDetour(roadblock({ status: "completed", detourRoute: detour }))).toBe(false);
    expect(showsDetour(roadblock())).toBe(false);
  });

  test("opening a roadblock with a detour fits the pin, its closed stretches and the whole detour", () => {
    const points = detourFocusPoints(roadblock({ segments: [fullStretch], detourRoute: detour }));
    expect(points).toContainEqual(pin);
    expect(points).toContainEqual(fullStretch.path[0]);
    expect(points).toContainEqual(detour.path[2]);
  });

  test("without a detour there is nothing extra to fit", () => {
    expect(detourFocusPoints(roadblock({ segments: [fullStretch] }))).toEqual([]);
  });
});
