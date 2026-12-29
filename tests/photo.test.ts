import { describe, expect, test } from "bun:test";
import { fitInside, pickProblem } from "@/lib/photo";

describe("fitInside: how large a photo becomes", () => {
  test("the long side gets the limit, and the shape stays the same", () => {
    expect(fitInside(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitInside(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitInside(4000, 4000, 1600)).toEqual({ width: 1600, height: 1600 });
  });

  test("a small photo is never made larger", () => {
    expect(fitInside(640, 480, 1600)).toEqual({ width: 640, height: 480 });
  });

  test("whole pixels, and never zero, also for a very long and thin picture", () => {
    expect(fitInside(4001, 2999, 1600)).toEqual({ width: 1600, height: 1199 });
    expect(fitInside(20000, 3, 1600)).toEqual({ width: 1600, height: 1 });
  });
});

describe("pickProblem: which files the photo box takes", () => {
  test("JPG, PNG and WebP", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) expect(pickProblem({ type, size: 5_000_000 })).toBeNull();
  });

  test("anything else is refused, with a message that says what to use", () => {
    for (const type of ["image/heic", "image/gif", "image/svg+xml", "application/pdf", "video/mp4", ""]) {
      expect(pickProblem({ type, size: 5000 })).toBe("Use a JPG, PNG or WebP photo.");
    }
  });

  test("a huge file is refused before the phone tries to open it", () => {
    expect(pickProblem({ type: "image/jpeg", size: 30 * 1024 * 1024 })).toBeNull();
    expect(pickProblem({ type: "image/jpeg", size: 30 * 1024 * 1024 + 1 })).toBe("That photo is too big. Choose one under 30 MB.");
  });
});
