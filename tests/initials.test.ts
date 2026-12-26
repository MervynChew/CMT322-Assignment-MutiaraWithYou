import { describe, expect, test } from "bun:test";
import { initialsOf } from "@/lib/initials";

describe("initialsOf: the letters in a person's avatar circle", () => {
  test("the first letters of the first two words, in capitals", () => {
    expect(initialsOf("Nur Aisyah binti Ahmad")).toBe("NA");
    expect(initialsOf("tan mei ling")).toBe("TM");
  });

  test("a one-word name gives one letter", () => {
    expect(initialsOf("Kumar")).toBe("K");
  });

  test("extra spaces at the start, end or middle are ignored", () => {
    expect(initialsOf("  Lim    Wei  ")).toBe("LW");
  });

  test("words that don't start with a letter are skipped, so no brackets or @ in the circle", () => {
    expect(initialsOf("Ahmad (Ops)")).toBe("A");
    expect(initialsOf("Lim @ Ali")).toBe("LA");
  });

  test("letters of any language work, including Chinese and accented letters", () => {
    expect(initialsOf("陈伟明")).toBe("陈");
    expect(initialsOf("ñandú pérez")).toBe("ÑP");
  });

  test("a letter made of two code units (outside the basic range) stays whole", () => {
    expect(initialsOf("𠀋 Lee")).toBe("𠀋L");
  });

  test("a name with no letters at all gives a question mark, never an empty circle", () => {
    expect(initialsOf("")).toBe("?");
    expect(initialsOf("  ( ) - ")).toBe("?");
  });
});
