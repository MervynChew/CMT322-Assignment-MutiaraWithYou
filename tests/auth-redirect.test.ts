import { describe, expect, test } from "bun:test";
import { destinationFor } from "@/lib/auth/redirect";

describe("destinationFor", () => {
  test("an admin goes to the console by default", () => {
    expect(destinationFor("admin", null)).toBe("/admin");
  });

  test("an admin may go back to the console page they asked for", () => {
    expect(destinationFor("admin", "/admin/reports")).toBe("/admin/reports");
  });

  test("an admin who asked for a public page still lands in the console", () => {
    expect(destinationFor("admin", "/map")).toBe("/admin");
  });

  test("a citizen goes home by default", () => {
    expect(destinationFor("public", null)).toBe("/");
  });

  test("a citizen goes back to the page they asked for", () => {
    expect(destinationFor("public", "/map?area=jelutong")).toBe("/map?area=jelutong");
  });

  test("a citizen is never sent into the console", () => {
    expect(destinationFor("public", "/admin")).toBe("/");
  });

  test.each([
    ["another website", "https://evil.com"],
    ["a protocol-relative link", "//evil.com"],
    ["a backslash trick (browsers read /\\ as //)", "/\\evil.com"],
    ["a hidden tab (browsers drop it, leaving //)", "/\t/evil.com"],
    ["a script link", "javascript:alert(1)"],
  ])("blocks %s", (_kind, next) => {
    expect(destinationFor("public", next)).toBe("/");
    expect(destinationFor("admin", next)).toBe("/admin");
  });
});
