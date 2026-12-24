import { describe, expect, test } from "bun:test";
import { formatPhone, toMalaysianMobile } from "@/lib/phone";

describe("toMalaysianMobile: reads a Malaysian mobile number however it is typed", () => {
  test.each([
    ["012-345 6789", "+60123456789"],
    ["0123456789", "+60123456789"],
    ["011-2345 6789", "+601123456789"], // 011 numbers have 11 digits
    ["+60 12-345 6789", "+60123456789"],
    ["+6012-345 6789", "+60123456789"], // the way we show it, so a shown number can be saved again
    ["6012-3456789", "+60123456789"],
    ["+60 012-345 6789", "+60123456789"], // a common slip: +60 and the 0
    ["019 876 5432", "+60198765432"],
  ])("%s becomes %s", (typed, saved) => {
    expect(toMalaysianMobile(typed)).toBe(saved);
  });

  test.each([
    ["03-1234 5678", "a KL landline (no SMS or WhatsApp)"],
    ["04-123 4567", "a Penang landline"],
    ["012345678", "only 9 digits"],
    ["0123456789012", "13 digits"],
    ["0---------", "dashes, no real number"],
    ["0 - - - - -", "spaces and dashes only"],
    ["+0123456789", "a + without a country code"],
    ["+65 9123 4567", "a Singapore number"],
    ["++60123456789", "two + signs"],
    ["012-345 678a", "a letter"],
    ["", "nothing"],
  ])("refuses %s (%s)", (typed) => {
    expect(toMalaysianMobile(typed)).toBeNull();
  });
});

describe("formatPhone: shows a saved number as +6012-345 6789", () => {
  test("a 10-digit mobile number", () => {
    expect(formatPhone("+60123456788")).toBe("+6012-345 6788");
  });

  test("an 11-digit 011 number", () => {
    expect(formatPhone("+601123456789")).toBe("+6011-2345 6789");
  });

  test("numbers saved before this rule (typed by hand) are shown the same way", () => {
    expect(formatPhone("+60 12-345 6789")).toBe("+6012-345 6789");
    expect(formatPhone("012-345 6789")).toBe("+6012-345 6789");
  });

  test("anything it cannot read is shown as it is, and no number stays empty", () => {
    expect(formatPhone("03-1234 5678")).toBe("03-1234 5678");
    expect(formatPhone("")).toBe("");
  });
});
