import { describe, expect, test } from "bun:test";
import { Glob } from "bun";

// A layout does not stop its pages from running: Next.js renders the page next to the layout,
// and the page's output still goes into the data sent to the browser. So every admin page must
// check the admin itself, by wrapping its content in <AdminOnly>. This test fails if a new
// admin page forgets it.
const pages = [...new Glob("src/app/admin/**/page.tsx").scanSync()].sort();

describe("every admin page checks the admin on the server itself", () => {
  test("finds the admin pages", () => {
    expect(pages.length).toBeGreaterThanOrEqual(5);
  });

  test.each(pages)("%s wraps its content in <AdminOnly>", async (file) => {
    const source = await Bun.file(file).text();
    expect(source).toContain('import { AdminOnly } from "@/components/modules/gov/admin-only"');
    expect(source).toMatch(/return \(?\s*<AdminOnly>/);
  });

  test("the admin layout uses <AdminOnly> too", async () => {
    const source = await Bun.file("src/app/admin/layout.tsx").text();
    expect(source).toContain("<AdminOnly>");
  });
});
