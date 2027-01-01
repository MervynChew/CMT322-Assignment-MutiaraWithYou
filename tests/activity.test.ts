import { describe, expect, test } from "bun:test";
import { ACTIVITY_PING_MS, idleSignInPath, shouldPing } from "@/lib/auth/activity";

describe("shouldPing: tell the server at most once every 15 seconds", () => {
  const NOW = 1_800_000_000_000;

  test("the limit is 15 seconds", () => {
    expect(ACTIVITY_PING_MS).toBe(15_000);
  });

  test("never told the server yet: tell it now", () => {
    expect(shouldPing(NOW, null)).toBe(true);
  });

  test("told it 14.9 seconds ago: wait", () => {
    expect(shouldPing(NOW, NOW - 14_900)).toBe(false);
  });

  test("told it 15 seconds ago or more: tell it again", () => {
    expect(shouldPing(NOW, NOW - 15_000)).toBe(true);
    expect(shouldPing(NOW, NOW - 40 * 60_000)).toBe(true);
  });
});

describe("idleSignInPath: where an idle person is sent", () => {
  test("keeps the page they were on, so they come back to it", () => {
    expect(idleSignInPath("/map")).toBe("/sign-in?reason=idle&next=%2Fmap");
    expect(idleSignInPath("/admin/reports")).toBe("/sign-in?reason=idle&next=%2Fadmin%2Freports");
    expect(idleSignInPath("/admin/reports", "?ticket=RPT-1002")).toBe("/sign-in?reason=idle&next=%2Fadmin%2Freports%3Fticket%3DRPT-1002");
  });

  test("never sends them back to the sign-in or sign-up page after signing in", () => {
    expect(idleSignInPath("/sign-in")).toBe("/sign-in?reason=idle");
    expect(idleSignInPath("/sign-up")).toBe("/sign-in?reason=idle");
  });
});
