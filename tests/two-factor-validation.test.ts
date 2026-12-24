import { describe, expect, test } from "bun:test";
import { totpCodeSchema, totpSetupSchema } from "@/lib/validation/two-factor";

const FACTOR = "11111111-1111-4111-8111-111111111111";

describe("totpCodeSchema: the 6-digit code from the authenticator app", () => {
  test("accepts 6 digits", () => {
    expect(totpCodeSchema.parse({ code: "123456" })).toEqual({ code: "123456" });
  });

  test("removes spaces people copy from the app (123 456)", () => {
    expect(totpCodeSchema.parse({ code: " 123 456 " })).toEqual({ code: "123456" });
  });

  test.each(["", "12345", "1234567", "abcdef", "12345a", "١٢٣٤٥٦"])("rejects %p", (code) => {
    const result = totpCodeSchema.safeParse({ code });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Type the 6-digit code from your authenticator app.");
  });

  test("rejects a missing or non-text code", () => {
    expect(totpCodeSchema.safeParse({}).success).toBe(false);
    expect(totpCodeSchema.safeParse({ code: 123456 }).success).toBe(false);
  });
});

describe("totpSetupSchema: finishing the setup", () => {
  test("needs the setup id and the code", () => {
    expect(totpSetupSchema.parse({ factorId: FACTOR, code: "654321" })).toEqual({ factorId: FACTOR, code: "654321" });
  });

  test("rejects a made-up setup id", () => {
    expect(totpSetupSchema.safeParse({ factorId: "../factors", code: "654321" }).success).toBe(false);
    expect(totpSetupSchema.safeParse({ code: "654321" }).success).toBe(false);
  });
});
