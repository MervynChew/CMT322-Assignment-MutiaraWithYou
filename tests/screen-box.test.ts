import { describe, expect, test } from "bun:test";
import { shiftInto, type ScreenBox } from "@/lib/screen-box";

// A computer screen of 1280 x 900: the search card covers the left, the navbar the top, the legend the bottom.
const free: ScreenBox = { left: 420, top: 80, right: 1270, bottom: 820 };
/** A station box of 260 x 200 with its top-left corner here. */
const box = (left: number, top: number): ScreenBox => ({ left, top, right: left + 260, bottom: top + 200 });

describe("shiftInto: how far the map moves so a station's box can be read", () => {
  test("a box that nothing covers does not move the map", () => {
    expect(shiftInto(box(600, 300), free)).toEqual([0, 0]);
    expect(shiftInto(free, free)).toEqual([0, 0]);
  });

  test("a box under the search card or the navbar comes out from under it", () => {
    expect(shiftInto(box(400, 300), free)).toEqual([-20, 0]);
    expect(shiftInto(box(600, 50), free)).toEqual([0, -30]);
  });

  test("a box past the right edge or behind the legend comes back in", () => {
    expect(shiftInto(box(1030, 300), free)).toEqual([20, 0]);
    expect(shiftInto(box(600, 650), free)).toEqual([0, 30]);
  });

  test("both ways at once", () => {
    expect(shiftInto(box(400, 650), free)).toEqual([-20, 30]);
  });

  test("when there is too little room, the start of the box shows: the name comes first", () => {
    const small: ScreenBox = { left: 100, top: 100, right: 200, bottom: 150 };
    expect(shiftInto(box(150, 120), small)).toEqual([50, 20]);
    expect(shiftInto(box(0, 0), small)).toEqual([-100, -100]);
  });
});
