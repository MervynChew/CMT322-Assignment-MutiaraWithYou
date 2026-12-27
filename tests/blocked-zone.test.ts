import { describe, expect, test } from "bun:test";
import { drawnReach, fitRadius, RADIUS_MAX, RADIUS_MIN, smallestRadius, zoneProblem } from "@/lib/blocked-zone";
import type { ClosureSegment, DetourRoute, LatLng, Roadblock } from "@/lib/types";

// The blocked zone is the circle around the pin. It must always cover everything the admin drew:
// the closed roads and the detour.
const pin: LatLng = { lat: 5.4, lng: 100.3 };
/** A place this many metres north of the pin (0.001 degree of latitude is about 111 m). */
const north = (m: number): LatLng => ({ lat: 5.4 + m / 111_195, lng: 100.3 });
const closed = (m: number) => [{ id: "s", kind: "full", road: "", path: [pin, north(m)], lengthM: m }] as ClosureSegment[];
const detour = (m: number): DetourRoute => ({ path: [pin, north(m), north(20)], roads: [], lengthM: m });
const rb = (extra: Partial<Roadblock> = {}) => ({ ...pin, id: "a", radiusM: 150, ...extra }) as Roadblock;

describe("drawnReach: how far the drawn lines go from the pin", () => {
  test("nothing drawn", () => {
    expect(drawnReach(rb())).toBe(0);
  });

  test("the farthest one counts, a closed road or the detour", () => {
    expect(Math.round(drawnReach(rb({ segments: closed(329) })))).toBe(329);
    expect(Math.round(drawnReach(rb({ segments: closed(329), detourRoute: detour(613) })))).toBe(613);
    expect(Math.round(drawnReach(rb({ segments: closed(700), detourRoute: detour(613) })))).toBe(700);
  });

  test("a line that is still being drawn counts too", () => {
    expect(Math.round(drawnReach(rb({ segments: closed(100) }), [pin, north(400)]))).toBe(400);
  });
});

describe("smallestRadius: the slider can't go below this", () => {
  test("covers the detour, not only the closed road (the bug: 330 m with a detour 613 m away)", () => {
    expect(smallestRadius(rb({ segments: closed(329), detourRoute: detour(613) }))).toBe(620);
  });

  test("nothing drawn: the normal smallest size", () => {
    expect(smallestRadius(rb())).toBe(RADIUS_MIN);
    expect(smallestRadius(rb({ segments: closed(12) }))).toBe(RADIUS_MIN);
  });

  test("never more than the biggest size", () => {
    expect(smallestRadius(rb({ detourRoute: detour(1500) }))).toBe(RADIUS_MAX);
  });
});

describe("fitRadius: makes the circle big enough", () => {
  test("a circle that is too small grows", () => {
    expect(fitRadius(rb({ radiusM: 330, detourRoute: detour(613) })).radiusM).toBe(620);
  });

  test("a circle that is big enough stays as the admin set it", () => {
    const fine = rb({ radiusM: 800, detourRoute: detour(613) });
    expect(fitRadius(fine)).toBe(fine);
  });

  test("grows for a line that is still being drawn", () => {
    expect(fitRadius(rb({ radiusM: 150 }), [pin, north(158)]).radiusM).toBe(160);
  });
});

describe("zoneProblem: may this roadblock be posted?", () => {
  test("everything inside the circle is fine", () => {
    expect(zoneProblem(rb())).toBeNull();
    expect(zoneProblem(rb({ radiusM: 620, segments: closed(329), detourRoute: detour(613) }))).toBeNull();
  });

  test("what fitRadius gives is always fine, up to the biggest size", () => {
    for (const m of [40, 150, 333.3, 620, 999]) expect(zoneProblem(fitRadius(rb({ detourRoute: detour(m) })))).toBeNull();
  });

  test("a detour or a closed road outside the circle is refused, also a little", () => {
    expect(zoneProblem(rb({ radiusM: 330, detourRoute: detour(613) }))).toBe(
      "The detour goes 613 m from the pin, outside the blocked zone (330 m). Make the radius bigger, or draw it closer to the pin.",
    );
    expect(zoneProblem(rb({ radiusM: 150, segments: closed(158) }))).toStartWith("A closed road goes");
  });

  test("too far for any circle: a bigger radius does not help, so the message does not say that", () => {
    expect(zoneProblem(rb({ radiusM: RADIUS_MAX, detourRoute: detour(1500) }))).toBe(
      "The detour goes 1.5 km from the pin, but the blocked zone can be at most 1.0 km. Draw it closer to the pin, or move the pin.",
    );
  });
});
