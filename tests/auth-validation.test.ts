import { describe, expect, test } from "bun:test";
import { fieldErrors, passwordValid, signInSchema, signUpSchema } from "@/lib/validation/auth";

const good = {
  name: "  Aisyah Rahman ",
  email: "  Aisyah.Rahman@Gmail.com ",
  phone: "+60 12-345 6789",
  password: "Strong#Pass1",
};

describe("signUpSchema", () => {
  test("accepts a good sign-up and tidies the name and email", () => {
    const result = signUpSchema.parse(good);
    expect(result.name).toBe("Aisyah Rahman");
    expect(result.email).toBe("aisyah.rahman@gmail.com");
    // The phone is saved in one standard form, however it was typed.
    expect(result.phone).toBe("+60123456789");
  });

  test("the phone is optional: a blank phone becomes undefined", () => {
    expect(signUpSchema.parse({ ...good, phone: "   " }).phone).toBeUndefined();
    expect(signUpSchema.parse({ ...good, phone: undefined }).phone).toBeUndefined();
  });

  test.each([
    ["fewer than 8 characters", "Sh#rt1a"],
    ["no uppercase letter", "weak#pass1"],
    ["no lowercase letter", "WEAK#PASS1"],
    ["no number", "Weak#Passs"],
    ["no symbol", "WeakPass12"],
  ])("refuses a password with %s", (_rule, password) => {
    expect(signUpSchema.safeParse({ ...good, password }).success).toBe(false);
  });

  test("allows 72 characters but refuses 73, the limit of the password hashing", () => {
    const base = "Aa1#";
    expect(signUpSchema.safeParse({ ...good, password: base + "a".repeat(68) }).success).toBe(true);
    expect(signUpSchema.safeParse({ ...good, password: base + "a".repeat(69) }).success).toBe(false);
  });

  test("refuses a bad email", () => {
    expect(signUpSchema.safeParse({ ...good, email: "aisyah@" }).success).toBe(false);
  });

  test("refuses a phone number that is not a Malaysian mobile number", () => {
    expect(signUpSchema.safeParse({ ...good, phone: "12345" }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...good, phone: "03-1234 5678" }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...good, phone: "0---------" }).success).toBe(false);
  });

  test("refuses a one-letter name", () => {
    expect(signUpSchema.safeParse({ ...good, name: " A " }).success).toBe(false);
  });

  test("accepts the names Malaysians really have, and tidies extra spaces", () => {
    for (const name of ["Siti Nur Aisyah binti Ahmad", "Muthu a/l Ramasamy", "Ahmad @ Mat Saman", "Mary D'Cruz", "陈伟明", "A. Rahman"]) {
      expect(signUpSchema.parse({ ...good, name }).name).toBe(name);
    }
    expect(signUpSchema.parse({ ...good, name: "  Aisyah    Rahman " }).name).toBe("Aisyah Rahman");
  });

  test("refuses digits, emoji and other symbols in a name", () => {
    for (const name of ["Aisyah123", "😀😀", "<b>Hi</b>", "-- --", "Ali #1"]) {
      expect(signUpSchema.safeParse({ ...good, name }).error?.issues[0]?.message).toBe("Use letters, spaces and . ' - / @ ( ) only.");
    }
  });

  test("refuses a name with a rude word", () => {
    expect(signUpSchema.safeParse({ ...good, name: "Ali Bodoh" }).error?.issues[0]?.message).toBe("Please use your real name, without rude words.");
  });

  test("drops extra fields, so nobody can send a role with the sign-up", () => {
    const result = signUpSchema.parse({ ...good, role: "admin" });
    expect("role" in result).toBe(false);
  });
});

describe("signInSchema", () => {
  test("tidies the email", () => {
    expect(signInSchema.parse({ email: " Ops@Example.com ", password: "x" }).email).toBe("ops@example.com");
  });

  test("does not apply the strength rules, because Supabase checks the password itself", () => {
    expect(signInSchema.safeParse({ email: "ops@example.com", password: "x" }).success).toBe(true);
  });

  test("refuses an empty password", () => {
    expect(signInSchema.safeParse({ email: "ops@example.com", password: "" }).success).toBe(false);
  });

  test("refuses a bad email", () => {
    expect(signInSchema.safeParse({ email: "ops", password: "Strong#Pass1" }).success).toBe(false);
  });
});

describe("fieldErrors", () => {
  test("gives one message for each box that has a problem", () => {
    const result = signUpSchema.safeParse({ name: "A", email: "nope", phone: "", password: "weak" });
    if (result.success) throw new Error("expected the sign-up to fail");
    expect(fieldErrors(result.error)).toEqual({
      name: "Enter your full name.",
      email: "Enter a valid email address.",
      password: "Your password doesn't meet every rule yet.",
    });
  });

  test("keeps the first message when one box has two problems", () => {
    // 80 letters: too long for the hashing limit AND missing the other rules.
    const result = signUpSchema.safeParse({ ...good, password: "a".repeat(80) });
    if (result.success) throw new Error("expected the sign-up to fail");
    expect(fieldErrors(result.error)).toEqual({ password: "Use at most 72 characters." });
  });
});

describe("passwordValid", () => {
  test("is true only when every rule passes", () => {
    expect(passwordValid("Strong#Pass1")).toBe(true);
    expect(passwordValid("Strong#Pass")).toBe(false);
  });
});
