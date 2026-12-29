import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportReportsPdf } from "@/lib/report-pdf";
import type { Report } from "@/lib/types";

// Outside a browser, jsPDF saves the file in the current folder. So the test works in an empty one.
const home = process.cwd();
const realFetch = globalThis.fetch;
const folder = mkdtempSync(join(tmpdir(), "report-pdf-"));
beforeAll(() => process.chdir(folder));
afterEach(() => void (globalThis.fetch = realFetch));
afterAll(() => {
  process.chdir(home);
  rmSync(folder, { recursive: true, force: true });
});

const at = "2026-12-29T04:59:00.000Z"; // 29 Dec, 12:59 pm in Malaysia: the longest kind of time
const report = (id: string, viewed: boolean, focused: boolean): Report => ({
  id,
  roadblockId: "11111111-0000-4000-8000-000000000001",
  userId: "aaaaaaaa-0000-4000-8000-000000000001",
  reporterName: "Citizen A",
  reporterEmail: "citizen-a@example.com",
  road: "Jalan Sultan Azlan Shah",
  areaId: "bayan-lepas",
  createdAt: at,
  viewed,
  focused,
  entries: [{ at, observedAt: at, category: "inaccurate-status", note: "The barrier is not there any more.", photos: [] }],
});

/** The smallest file that still says "I am a JPG of this size": its header, and no picture. */
const jpg = (w: number, h: number) =>
  new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, // "JFIF"
    0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, // height, width, 3 colours
    0xff, 0xd9,
  ]);

test("the overview table shows every text in full, also 'Pending review · Focus'", async () => {
  const name = await exportReportsPdf(
    [report("RPT-1001", false, true), report("RPT-1002", true, true), report("RPT-1003", false, false)],
    { exportedBy: "Admin D" },
  );
  const pdf = readFileSync(join(folder, name), "latin1");
  // Every text on the first page, in order: "(...) Tj" is how a PDF writes one.
  const overview = [...pdf.slice(0, pdf.indexOf("endstream")).matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1]);
  const row = (id: string) => overview.slice(overview.indexOf(id), overview.indexOf(id) + 5);

  expect(row("RPT-1001")).toEqual(["RPT-1001", "Jalan Sultan Azlan Shah", "Inaccurate closure status", "29 Dec, 12:59 pm", "Pending review · Focus"]);
  expect(row("RPT-1002")[4]).toBe("Viewed · Focus");
  expect(row("RPT-1003")[4]).toBe("Pending review");
});

test("photos keep their shape, and one that can't be loaded is named, not left out in silence", async () => {
  const files: Record<string, Response> = {
    "/api/report-photos/wide": new Response(jpg(1600, 800)),
    "/api/report-photos/tall": new Response(jpg(900, 1600)),
    "/api/report-photos/gone": new Response("Not found", { status: 404 }),
  };
  globalThis.fetch = (async (url: string) => files[url]) as unknown as typeof fetch;

  const withPhotos = report("RPT-1004", false, false);
  withPhotos.entries[0].photos = ["/api/report-photos/wide", "/api/report-photos/gone", "/api/report-photos/tall"];
  const name = await exportReportsPdf([withPhotos], { exportedBy: "Admin D" });
  const pdf = readFileSync(join(folder, name), "latin1");

  // "w 0 0 h x y cm /I0 Do" is how a PDF draws a picture. Both fit in 120 x 120 points.
  const drawn = [...pdf.matchAll(/([\d.]+) 0 0 ([\d.]+) [\d.]+ [\d.]+ cm\s*\/I\d+ Do/g)].map((m) => [Number(m[1]), Number(m[2])]);
  expect(drawn).toEqual([[120, 60], [67.5, 120]]);
  expect(pdf).toContain("(Photos: 3) Tj");
  expect(pdf).toContain("(Photo 2 could not be loaded.) Tj");
});
