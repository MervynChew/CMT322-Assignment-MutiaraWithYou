import { describe, expect, test } from "bun:test";
import { profileUpdateSchema, toProfileRow } from "@/lib/validation/profile";

const PHONE_MESSAGE = "Enter a Malaysian mobile number, e.g. 012-345 6789.";

/** The first message Zod gives for this input, or null when the input is fine. */
function problem(input: unknown): string | null {
  const result = profileUpdateSchema.safeParse(input);
  return result.success ? null : (result.error.issues[0]?.message ?? "");
}

describe("profileUpdateSchema: changes to your own profile", () => {
  test("a new name is accepted and the extra spaces are removed", () => {
    expect(profileUpdateSchema.parse({ name: "  Aisyah Rahman " })).toEqual({ name: "Aisyah Rahman" });
  });

  test("a Malaysian mobile number is saved in one standard form, however it is typed", () => {
    expect(profileUpdateSchema.parse({ phone: " +60 12-345 6789 " })).toEqual({ phone: "+60123456789" });
    expect(profileUpdateSchema.parse({ phone: "011-2345 6789" })).toEqual({ phone: "+601123456789" });
  });

  test("a blank phone means 'remove my number' (saved as null)", () => {
    expect(profileUpdateSchema.parse({ phone: "   " })).toEqual({ phone: null });
  });

  test("name and phone can change together (the admin form sends both)", () => {
    expect(profileUpdateSchema.parse({ name: "Aisyah", phone: "012-345 6789" })).toEqual({ name: "Aisyah", phone: "+60123456789" });
  });

  test("uses the same name rule as sign-up", () => {
    expect(problem({ name: " A " })).toBe("Enter your full name.");
    expect(problem({ name: "A".repeat(101) })).toBe("Use at most 100 characters.");
    expect(problem({ name: 42 })).not.toBeNull();
    expect(problem({ name: "Aisyah123" })).toBe("Use letters, spaces and . ' - / @ ( ) only.");
    expect(problem({ name: "Mat Sial" })).toBe("Please use your real name, without rude words.");
  });

  test("uses the same phone rule as sign-up", () => {
    expect(problem({ phone: "12345" })).toBe(PHONE_MESSAGE);
    expect(problem({ phone: "+1 415 555 0100" })).toBe(PHONE_MESSAGE);
    expect(problem({ phone: "0".repeat(21) })).toBe(PHONE_MESSAGE);
    expect(problem({ phone: "03-1234 5678" })).toBe(PHONE_MESSAGE);
    expect(problem({ phone: "0---------" })).toBe(PHONE_MESSAGE);
  });

  test("an empty change is refused", () => {
    expect(problem({})).toBe("There is nothing to save.");
    expect(problem(null)).not.toBeNull();
  });

  test("role, email and id are dropped, so they can never be changed here", () => {
    expect(profileUpdateSchema.parse({ name: "Aisyah", role: "admin", email: "x@example.com", id: "someone-else" })).toEqual({ name: "Aisyah" });
  });
});

describe("toProfileRow: the database columns to change", () => {
  test("name goes to full_name and phone to phone", () => {
    expect(toProfileRow({ name: "Aisyah", phone: "012-345 6789" })).toEqual({ full_name: "Aisyah", phone: "012-345 6789" });
  });

  test("a field that was not sent is left out, so it stays as it is", () => {
    expect(toProfileRow({ phone: "012-345 6789" })).toEqual({ phone: "012-345 6789" });
    expect(Object.keys(toProfileRow({ name: "Aisyah" }))).toEqual(["full_name"]);
  });

  test("removing the phone also turns the old WhatsApp and SMS columns off, in the same save", () => {
    expect(toProfileRow({ phone: null })).toEqual({ phone: null, notify_whatsapp: false, notify_sms: false });
  });

  test("changing the phone, or only the name, leaves the switches as they are", () => {
    expect(toProfileRow({ phone: "012-345 6789" })).not.toHaveProperty("notify_sms");
    expect(toProfileRow({ name: "Aisyah" })).not.toHaveProperty("notify_whatsapp");
  });
});
