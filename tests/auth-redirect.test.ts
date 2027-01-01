import { describe, expect, test } from "bun:test";
import { afterPassword, destinationFor } from "@/lib/auth/redirect";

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
    ["one folder up, which leaves //", "/..//evil.com"],
    ["one folder up from an admin page", "/admin/..//evil.com/login"],
    ["the same, with the dots written as %2e", "/admin/%2e%2e//evil.com"],
    ["the same, with one dot as %2e", "/admin/.%2e//evil.com"],
    ["two folders up", "/admin/x/../..//evil.com"],
    ["a dot that means this folder", "/.//evil.com"],
    ["one folder up with backslashes", "/admin/..\\/evil.com"],
    ["an address that no browser can read", "/\\["],
  ])("blocks %s", (_kind, next) => {
    expect(destinationFor("public", next)).toBe("/");
    expect(destinationFor("admin", next)).toBe("/admin");
  });

  test("the page after working out the dots decides, not how the address starts", () => {
    expect(destinationFor("admin", "/admin/../map")).toBe("/admin");
    expect(destinationFor("public", "/map/../admin/reports")).toBe("/");
    expect(destinationFor("public", "/map/../reports?tab=mine")).toBe("/reports?tab=mine");
  });

  test("a normal page keeps its question mark and hash parts", () => {
    expect(destinationFor("admin", "/admin/reports?ticket=RPT-1002")).toBe("/admin/reports?ticket=RPT-1002");
    expect(destinationFor("public", "/map?area=jelutong&at=2027-01-02T10%3A00#list")).toBe("/map?area=jelutong&at=2027-01-02T10%3A00#list");
  });
});

describe("afterPassword: an admin still has to type the 6-digit code", () => {
  test("a citizen goes straight to the page", () => {
    expect(afterPassword("public", "/map")).toBe("/map");
    expect(afterPassword("public", "/admin/reports?ticket=RPT-1002")).toBe("/");
  });

  test("an admin goes to the code step, which remembers the page (a link in an email)", () => {
    expect(afterPassword("admin", "/admin/reports?ticket=RPT-1002")).toBe("/two-factor?next=%2Fadmin%2Freports%3Fticket%3DRPT-1002");
  });

  test("an admin without a page to go back to gets the plain address", () => {
    expect(afterPassword("admin", null)).toBe("/two-factor");
    expect(afterPassword("admin", "//evil.com")).toBe("/two-factor");
    expect(afterPassword("admin", "/admin/..//evil.com")).toBe("/two-factor");
  });
});
