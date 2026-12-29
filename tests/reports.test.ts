import { describe, expect, test } from "bun:test";
import { mayOpenReportPhotos, reportReviewerProblem } from "@/lib/auth/admin-access";
import {
  ADMIN_REPORT_COLUMNS,
  readAdminReports,
  readMyReports,
  REPORT_COLUMNS,
  reportCode,
  toReport,
  toReportCounts,
  type ReportRow,
} from "@/lib/data/report-feed";
import {
  applyReview,
  needReview,
  newListArrived,
  REPORT_ACTIONS,
  reviewFailed,
  reviewProblem,
  reviewSaved,
  reviewStarted,
  shownReports,
  splitReview,
  type Review,
  type ReviewScreen,
} from "@/lib/report-review";
import { config as proxyConfig } from "@/proxy";
import type { Report, Viewer } from "@/lib/types";
import { NOTIFICATION_DEFAULTS } from "@/lib/validation/notifications";
import {
  MAX_PHOTOS,
  MAX_REVIEW,
  MAX_UPDATES,
  observedProblem,
  parseReport,
  parseReview,
  PHOTO_MAX_BYTES,
  photoProblem,
  REPORT_CATEGORY_IDS,
  REPORT_NOTE_MAX,
  REPORT_NOTE_MIN,
  reporterProblem,
  reportFields,
  reportFormData,
  reportPhotos,
  updatesLeft,
} from "@/lib/validation/report";

const NOW = Date.parse("2026-12-29T04:00:00Z");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const at = (ms: number) => new Date(ms).toISOString();

const good = {
  roadblockId: "11111111-2222-4333-8444-555555555555",
  observedAt: at(NOW - 60 * MINUTE),
  category: "safety-hazard",
  note: "The barrier fell over and blocks the left lane.",
};
const message = (input: unknown) => {
  const parsed = parseReport(input, NOW);
  return parsed.ok ? "saved" : parsed.message;
};

const person = (role: "public" | "admin"): Viewer => ({
  role,
  id: "11111111-2222-4333-8444-555555555555",
  name: "Test Person",
  email: "person@example.com",
  phone: "",
  memberSince: "2026-12-01T00:00:00.000Z",
  notifications: NOTIFICATION_DEFAULTS,
  followedAreas: [],
});

describe("who may send a report", () => {
  test("a citizen may; a guest and an admin may not", () => {
    expect(reporterProblem(person("public"))).toBeNull();
    expect(reporterProblem({ role: "guest" })).toContain("Sign in");
    expect(reporterProblem(person("admin"))).toBe("Only citizens can send a report.");
  });
});

describe("what the server accepts in a report", () => {
  test("a good report passes, with spaces around the text taken off", () => {
    expect(parseReport({ ...good, note: `  ${good.note}  ` }, NOW)).toEqual({ ok: true, data: good as never });
  });

  test("extra fields are dropped, so nobody can report as someone else or as already viewed", () => {
    const parsed = parseReport({ ...good, citizenId: "x", reporterName: "Someone Else", viewedAt: at(NOW) }, NOW);
    expect(parsed.ok && Object.keys(parsed.data).sort()).toEqual(["category", "note", "observedAt", "roadblockId"]);
  });

  test("the roadblock must be a real id", () => {
    for (const roadblockId of ["", "rb-1", null, "1 or 1=1"]) expect(message({ ...good, roadblockId })).toBe("Choose the roadblock you are reporting.");
  });

  test("the category must be one from the list", () => {
    for (const category of REPORT_CATEGORY_IDS) expect(message({ ...good, category })).toBe("saved");
    for (const category of ["", "spam", null, undefined]) expect(message({ ...good, category })).toBe("Pick a category.");
  });

  test("the text has a shortest and a longest size", () => {
    expect(message({ ...good, note: "a".repeat(REPORT_NOTE_MIN) })).toBe("saved");
    expect(message({ ...good, note: "a".repeat(REPORT_NOTE_MIN - 1) })).toContain("at least 15 characters");
    expect(message({ ...good, note: " ".repeat(40) })).toContain("at least 15 characters");
    expect(message({ ...good, note: "a".repeat(REPORT_NOTE_MAX) })).toBe("saved");
    expect(message({ ...good, note: "a".repeat(REPORT_NOTE_MAX + 1) })).toContain("500 characters");
  });

  test("characters are counted like the database does: an emoji is one, not two", () => {
    expect(message({ ...good, note: "🚧".repeat(REPORT_NOTE_MIN - 1) })).toContain("at least 15 characters");
    expect(message({ ...good, note: "🚧".repeat(REPORT_NOTE_MAX) })).toBe("saved");
  });

  test("input that is not a report at all is refused, not crashed on", () => {
    for (const input of [undefined, null, "text", 7, []]) expect(parseReport(input, NOW).ok).toBe(false);
  });
});

describe("the photos in a report", () => {
  const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
  const photo = (byte: number) => new Blob([JPG, new Uint8Array([byte])], { type: "image/jpeg" });

  test("the form packs the text and the photos, and the server gets the same ones in the same order", async () => {
    const form = reportFormData(good as never, [photo(1), photo(2)]);
    expect(parseReport(reportFields(form), NOW)).toEqual({ ok: true, data: good as never });
    const sent = reportPhotos(form);
    if (!sent.ok) throw new Error(sent.message);
    const last = await Promise.all(sent.photos.map(async (file) => new Uint8Array(await file.arrayBuffer()).at(-1)));
    expect(last).toEqual([1, 2]);
  });

  test("a report without photos is fine; a form without any field is refused, not crashed on", () => {
    expect(reportPhotos(reportFormData(good as never, []))).toEqual({ ok: true, photos: [] });
    expect(parseReport(reportFields(new FormData()), NOW).ok).toBe(false);
  });

  test("at most 4, and only real files", () => {
    expect(reportPhotos(reportFormData(good as never, Array(MAX_PHOTOS).fill(photo(1)))).ok).toBe(true);
    expect(reportPhotos(reportFormData(good as never, Array(MAX_PHOTOS + 1).fill(photo(1))))).toEqual({ ok: false, message: "You can add up to 4 photos." });
    const form = reportFormData(good as never, []);
    form.append("photos", "../../someone-else.jpg");
    expect(reportPhotos(form).ok).toBe(false);
  });

  test("the first bytes must be those of a JPG, whatever the name or type says", () => {
    const bytes = (text: string) => new TextEncoder().encode(text);
    expect(photoProblem({ size: 5000 }, JPG)).toBeNull();
    for (const head of [bytes("<html>"), bytes("%PDF-1.7"), new Uint8Array([0x89, 0x50, 0x4e, 0x47]), new Uint8Array([0xff, 0xd8]), new Uint8Array()]) {
      expect(photoProblem({ size: 5000 }, head)).toBe("One of the photos is not a real photo. Remove it and try again.");
    }
  });

  test("not empty, and at most 1 MB each", () => {
    expect(photoProblem({ size: PHOTO_MAX_BYTES }, JPG)).toBeNull();
    expect(photoProblem({ size: PHOTO_MAX_BYTES + 1 }, JPG)).toBe("Each photo must be 1 MB or smaller.");
    expect(photoProblem({ size: 0 }, new Uint8Array())).toContain("not a real photo");
  });

  test("4 full photos fit in one request, which Vercel and next.config.ts limit to 4.5 MB", () => {
    expect(MAX_PHOTOS * PHOTO_MAX_BYTES + 100_000).toBeLessThan(4.5 * 1000 * 1000);
  });

  test("the app and the database agree on the limits", async () => {
    const files = [...new Bun.Glob("supabase/migrations/*_report_photos.sql").scanSync(".")];
    expect(files).toHaveLength(1);
    const sql = await Bun.file(files[0]).text();
    expect(sql).toContain(`check (photo_no between 1 and ${MAX_PHOTOS})`);
    expect(sql).toContain(`false, ${PHOTO_MAX_BYTES}, array['image/jpeg']`);
  });
});

describe("who may open a photo", () => {
  test("a citizen (the database gives only their own), and an admin who passed two-step sign-in", () => {
    expect(mayOpenReportPhotos(person("public"), "not-admin")).toBe(true);
    expect(mayOpenReportPhotos(person("admin"), "ok")).toBe(true);
    expect(mayOpenReportPhotos(person("admin"), "enter-code")).toBe(false);
    expect(mayOpenReportPhotos(person("admin"), "setup-2fa")).toBe(false);
    expect(mayOpenReportPhotos({ role: "guest" }, "not-admin")).toBe(false);
  });
});

describe("the time the person saw it", () => {
  test("not in the future, but a clock that is a few minutes fast is fine", () => {
    expect(observedProblem(at(NOW), NOW)).toBeNull();
    expect(observedProblem(at(NOW + 4 * MINUTE), NOW)).toBeNull();
    expect(observedProblem(at(NOW + 6 * MINUTE), NOW)).toBe("That time is in the future.");
  });

  test("not more than a year ago, which catches a mistyped year", () => {
    expect(observedProblem(at(NOW - 364 * DAY), NOW)).toBeNull();
    expect(observedProblem(at(NOW - 367 * DAY), NOW)).toBe("Pick a time in the last 12 months.");
    expect(observedProblem("0026-12-29T04:00:00.000Z", NOW)).toBe("Pick a time in the last 12 months.");
  });

  test("something that is not a time is refused", () => {
    for (const value of ["", "yesterday", "2026-13-40T00:00:00.000Z"]) {
      expect(observedProblem(value, NOW)).toBe("When did you observe this?");
      expect(message({ ...good, observedAt: value })).toBe("When did you observe this?");
    }
    expect(message({ ...good, observedAt: null })).toBe("When did you observe this?");
  });

  test("the server refuses a future time too", () => {
    expect(message({ ...good, observedAt: at(NOW + DAY) })).toBe("That time is in the future.");
  });
});

describe("the app and the database agree on the limits", () => {
  test("categories, text size and number of updates", async () => {
    const files = [...new Bun.Glob("supabase/migrations/*_create_reports.sql").scanSync(".")];
    expect(files).toHaveLength(1);
    const sql = await Bun.file(files[0]).text();
    const listed = sql.match(/check \(category in \(([^)]+)\)\)/)?.[1].match(/[a-z-]+/g);
    expect([...(listed ?? [])]).toEqual(REPORT_CATEGORY_IDS);
    expect(sql).toContain(`between ${REPORT_NOTE_MIN} and ${REPORT_NOTE_MAX}`);
    expect(sql).toContain(`check (entry_no between 0 and ${MAX_UPDATES})`);
  });
});

const row: ReportRow = {
  id: 1001,
  citizen_id: "aaaaaaaa-0000-4000-8000-000000000001",
  roadblock_id: good.roadblockId,
  reporter_name: "Citizen A",
  reporter_email: "citizen-a@example.com",
  road: "Jalan Satu",
  area_id: "jelutong",
  created_at: "2026-12-29T03:00:00+00:00",
  viewed_at: null,
  focused_at: null,
  report_entries: [
    {
      category: "congestion",
      observed_at: "2026-12-29T02:30:00+00:00",
      note: "First text.",
      created_at: "2026-12-29T03:00:00+00:00",
      report_images: [{ id: "bbbbbbbb-0000-4000-8000-000000000002", photo_no: 2 }, { id: "bbbbbbbb-0000-4000-8000-000000000001", photo_no: 1 }],
    },
    { category: "safety-hazard", observed_at: "2026-12-29T03:30:00+00:00", note: "An update.", created_at: "2026-12-29T03:40:00+00:00", report_images: [] },
  ],
};

describe("a database row becomes a report on the screen", () => {
  test("the number, the road, every text and every photo, in order", () => {
    expect(reportCode(1001)).toBe("RPT-1001");
    expect(toReport(row)).toEqual({
      id: "RPT-1001",
      userId: row.citizen_id,
      reporterName: "Citizen A",
      reporterEmail: "citizen-a@example.com",
      roadblockId: good.roadblockId,
      road: "Jalan Satu",
      areaId: "jelutong",
      createdAt: "2026-12-29T03:00:00.000Z",
      viewed: false,
      viewedAt: undefined,
      focused: false,
      focusedAt: undefined,
      log: undefined,
      entries: [
        {
          at: "2026-12-29T03:00:00.000Z",
          observedAt: "2026-12-29T02:30:00.000Z",
          category: "congestion",
          note: "First text.",
          photos: ["/api/report-photos/bbbbbbbb-0000-4000-8000-000000000001", "/api/report-photos/bbbbbbbb-0000-4000-8000-000000000002"],
        },
        { at: "2026-12-29T03:40:00.000Z", observedAt: "2026-12-29T03:30:00.000Z", category: "safety-hazard", note: "An update.", photos: [] },
      ],
    });
  });

  test("the login check of proxy.ts also runs for a photo address (it skips addresses that end in .jpg)", () => {
    const runs = (path: string) => new RegExp(`^${proxyConfig.matcher[0]}$`).test(path);
    expect(runs(toReport(row).entries[0].photos[0])).toBe(true);
    expect(runs("/api/report-photos/x.jpg")).toBe(false);
  });

  test("a time in viewed_at means an admin has viewed it", () => {
    const report = toReport({ ...row, viewed_at: "2026-12-29T05:00:00+00:00" });
    expect(report.viewed).toBe(true);
    expect(report.viewedAt).toBe("2026-12-29T05:00:00.000Z");
  });

  test("updatesLeft: the first text does not count as an update", () => {
    const withEntries = (n: number): Report => ({ ...toReport(row), entries: Array(n).fill(toReport(row).entries[0]) });
    expect(updatesLeft(withEntries(1))).toBe(MAX_UPDATES);
    expect(updatesLeft(withEntries(MAX_UPDATES))).toBe(1);
    expect(updatesLeft(withEntries(MAX_UPDATES + 1))).toBe(0);
  });
});

describe("reading my own reports", () => {
  test("a failure says so, and never looks like 'you have no reports'", async () => {
    const report = toReport(row);
    expect(await readMyReports(async () => [report])).toEqual({ status: "ok", reports: [report] });
    const log = console.error;
    const lines: unknown[][] = [];
    console.error = (...line) => void lines.push(line);
    try {
      expect(await readMyReports(async () => { throw new Error("citizen-a@example.com"); })).toEqual({ status: "failed" });
    } finally {
      console.error = log;
    }
    expect(JSON.stringify(lines)).not.toContain("citizen-a"); // never who it is about
  });
});

describe("the number everyone may see", () => {
  test("only a total for each roadblock, and nothing about who", () => {
    const counts = toReportCounts([{ roadblock_id: "a", total: 3 }, { roadblock_id: "b", total: 1 }]);
    expect(counts).toEqual({ a: 3, b: 1 });
  });
});

describe("who may review reports (FR-04, FR-05)", () => {
  test("only an admin who passed two-step sign-in", () => {
    expect(reportReviewerProblem(person("admin"), "ok")).toBeNull();
    expect(reportReviewerProblem(person("admin"), "enter-code")).toContain("two-step sign-in");
    expect(reportReviewerProblem(person("admin"), "setup-2fa")).toContain("two-step sign-in");
    expect(reportReviewerProblem(person("public"), "not-admin")).toBe("Only admins can review reports.");
    expect(reportReviewerProblem({ role: "guest" }, "not-admin")).toContain("Sign in again");
  });
});

describe("what the server accepts in a review", () => {
  test("the numbers people see become the numbers in the database", () => {
    expect(parseReview({ ids: ["RPT-1001", "RPT-1012"], action: "focused" })).toEqual({ ok: true, data: { ids: [1001, 1012], action: "focused" } });
  });

  test("anything else is refused", () => {
    const refused = [
      undefined, null, "RPT-1001", {}, { ids: ["RPT-1001"] }, { ids: [], action: "viewed" }, { ids: "RPT-1001", action: "viewed" },
      { ids: ["RPT-1001"], action: "deleted" }, { ids: ["1001"], action: "viewed" }, { ids: [1001], action: "viewed" },
      { ids: ["RPT-1001 or 1=1"], action: "viewed" }, { ids: ["RPT-99999999999999999999"], action: "viewed" },
    ];
    for (const input of refused) expect(parseReview(input).ok).toBe(false);
  });

  test("at most 200 reports at a time, with a message that says so", () => {
    const ids = Array.from({ length: MAX_REVIEW + 1 }, (_, i) => `RPT-${1001 + i}`);
    expect(parseReview({ ids: ids.slice(1), action: "focused" }).ok).toBe(true);
    expect(parseReview({ ids, action: "focused" })).toEqual({ ok: false, message: "Choose at most 200 reports at a time." });
  });

  test("the app and the database know the same actions", async () => {
    const files = [...new Bun.Glob("supabase/migrations/*_review_reports.sql").scanSync(".")];
    expect(files).toHaveLength(1);
    const listed = (await Bun.file(files[0]).text()).match(/check \(action in \(([^)]+)\)\)/)?.[1].match(/[a-z]+/g);
    expect([...(listed ?? [])]).toEqual([...REPORT_ACTIONS]);
  });
});

describe("a report on the admin's screen", () => {
  const reviewed: ReportRow = {
    ...row,
    viewed_at: "2026-12-29T05:00:00+00:00",
    focused_at: "2026-12-29T05:10:00+00:00",
    report_logs: [
      { action: "viewed", admin_name: "Admin D", created_at: "2026-12-29T05:00:00+00:00" },
      { action: "focused", admin_name: "Admin D", created_at: "2026-12-29T05:10:00+00:00" },
    ],
  };

  test("the star and the log come from the database", () => {
    const report = toReport(reviewed);
    expect(report.focused).toBe(true);
    expect(report.focusedAt).toBe("2026-12-29T05:10:00.000Z");
    expect(report.log).toEqual([
      { at: "2026-12-29T05:00:00.000Z", action: "viewed", adminName: "Admin D" },
      { at: "2026-12-29T05:10:00.000Z", action: "focused", adminName: "Admin D" },
    ]);
  });

  test("a citizen's own list asks for no admin names", () => {
    expect(REPORT_COLUMNS).not.toContain("report_logs");
    expect(ADMIN_REPORT_COLUMNS).toContain("report_logs");
    expect(toReport(row).log).toBeUndefined();
  });

  test("when the list can't be read, it says 'failed', never 'no reports', and logs nobody's details", async () => {
    const lines: unknown[][] = [];
    const log = console.error;
    console.error = (...line) => void lines.push(line);
    try {
      expect(await readAdminReports(async () => { throw new Error("citizen-a@example.com"); })).toEqual({ status: "failed" });
    } finally {
      console.error = log;
    }
    expect(JSON.stringify(lines)).not.toContain("citizen-a");
    expect(await readAdminReports(async () => [toReport(row)])).toEqual({ status: "ok", reports: [toReport(row)] });
  });
});

const VIEWED = { viewed_at: "2026-12-29T05:00:00+00:00" };
const STARRED = { ...VIEWED, focused_at: "2026-12-29T05:10:00+00:00" };

describe("the star rule: a star is only for a viewed report", () => {
  const [pending, viewed, starred] = [toReport(row), toReport({ ...row, id: 1002, ...VIEWED }), toReport({ ...row, id: 1003, ...STARRED })];

  test("a pending report can't get a star, a viewed one can", () => {
    expect(reviewProblem(pending, "focused")).toBe("View the report first, then star it.");
    expect(reviewProblem(viewed, "focused")).toBeNull();
  });

  test("a starred report can't go back to pending until the star is removed", () => {
    expect(reviewProblem(starred, "unviewed")).toBe("Remove the star first, then mark it as pending.");
    expect(reviewProblem(viewed, "unviewed")).toBeNull();
  });

  test("marking as viewed and removing a star are always fine, also for an old report that breaks the rule", () => {
    const old = toReport({ ...row, focused_at: STARRED.focused_at });
    for (const report of [pending, viewed, starred, old]) {
      expect(reviewProblem(report, "viewed")).toBeNull();
      expect(reviewProblem(report, "unfocused")).toBeNull();
    }
  });

  test("many at once: the ones that may change, and the ones that are left out", () => {
    const ids = ["RPT-1001", "RPT-1002"];
    expect(splitReview([pending, viewed, starred], ids, "focused")).toEqual({ allowed: ["RPT-1002"], refused: ["RPT-1001"] });
    expect(splitReview([pending, viewed, starred], ids, "viewed")).toEqual({ allowed: ids, refused: [] });
    expect(splitReview([pending, viewed, starred], ["RPT-9999"], "focused")).toEqual({ allowed: [], refused: [] });
  });

  test("the screen never shows a pending report with a star, whatever was pressed", () => {
    const states = applyReview(applyReview([pending, viewed, starred], { ids: ["RPT-1001", "RPT-1002"], action: "focused" }), { ids: ["RPT-1003"], action: "unviewed" });
    expect(states.map((r) => [r.viewed, !!r.focused])).toEqual([[false, false], [true, true], [true, true]]);
  });
});

describe("applyReview: what the screen shows while the server is still saving", () => {
  const list = [toReport(row), toReport({ ...row, id: 1002, ...VIEWED }), toReport({ ...row, id: 1003, ...STARRED })];
  const state = (reports: Report[]) => reports.map((r) => `${r.viewed ? "viewed" : "pending"}${r.focused ? "*" : ""}`);

  test("changes only the chosen reports, and only what was asked", () => {
    expect(state(applyReview(list, { ids: ["RPT-1001"], action: "viewed" }))).toEqual(["viewed", "viewed", "viewed*"]);
    expect(state(applyReview(list, { ids: ["RPT-1002"], action: "focused" }))).toEqual(["pending", "viewed*", "viewed*"]);
    expect(state(applyReview(list, { ids: ["RPT-1003"], action: "unfocused" }))).toEqual(["pending", "viewed", "viewed"]);
    expect(state(applyReview(list, { ids: ["RPT-1002"], action: "unviewed" }))).toEqual(["pending", "pending", "viewed*"]);
  });

  test("never changes the server's own list, so a failed save can go back to it", () => {
    const before = structuredClone(list);
    applyReview(list, { ids: ["RPT-1002"], action: "focused" });
    expect(list).toEqual(before);
  });

  test("reports that are already like that are left out, so nothing is sent for them", () => {
    expect(needReview(list, ["RPT-1001", "RPT-1003"], "focused")).toEqual(["RPT-1001"]);
    expect(needReview(list, ["RPT-1003"], "focused")).toEqual([]);
    expect(needReview(list, ["RPT-1001"], "unviewed")).toEqual([]);
    expect(needReview(list, ["RPT-9999"], "viewed")).toEqual([]);
  });
});

describe("the reports on the screen while saves are running", () => {
  /** The server's list with one report: with or without a star. */
  const list = (star: boolean) => [toReport({ ...row, ...(star ? STARRED : VIEWED) })];
  const start = (star: boolean): ReviewScreen => ({ list: list(star), changes: [] });
  const star: Review = { ids: ["RPT-1001"], action: "focused" };
  const unstar: Review = { ids: ["RPT-1001"], action: "unfocused" };
  const hasStar = (screen: ReviewScreen) => !!shownReports(screen)[0].focused;

  test("a change shows at once, and a failed save goes back", () => {
    const saving = reviewStarted(start(false), star);
    expect(hasStar(saving)).toBe(true);
    expect(hasStar(reviewFailed(saving, star))).toBe(false);
  });

  test("saved, but the new list is not here yet: the star stays, with no blink", () => {
    const saved = reviewSaved(reviewStarted(start(false), star), star);
    expect(hasStar(saved)).toBe(true);
    expect(hasStar(newListArrived(saved, list(true)))).toBe(true);
  });

  test("the new list may also come first", () => {
    const early = newListArrived(reviewStarted(start(false), star), list(true));
    expect(hasStar(early)).toBe(true);
    expect(reviewSaved(early, star).changes).toEqual([]);
  });

  test("after the new list, the server is right again: another admin may have removed the star", () => {
    const done = newListArrived(reviewSaved(reviewStarted(start(false), star), star), list(true));
    expect(done.changes).toEqual([]);
    expect(hasStar(newListArrived(done, list(false)))).toBe(false);
    // Removed by someone else before we even got our new list.
    expect(hasStar(newListArrived(reviewSaved(reviewStarted(start(false), star), star), list(false)))).toBe(false);
  });

  test("a list that comes while the save is still running doesn't hide the change", () => {
    expect(hasStar(newListArrived(reviewStarted(start(false), star), list(false)))).toBe(true);
  });

  test("pressed twice, fast: the last press wins, also when the first answer comes in between", () => {
    let screen = reviewStarted(reviewStarted(start(false), star), unstar);
    expect(hasStar(screen)).toBe(false);
    screen = newListArrived(reviewSaved(screen, star), list(true));
    expect(hasStar(screen)).toBe(false);
    screen = newListArrived(reviewSaved(screen, unstar), list(false));
    expect(hasStar(screen)).toBe(false);
    expect(screen.changes).toEqual([]);
  });

  test("viewed and starred right after each other: both show at once, and stay when only the first is in the new list", () => {
    const view: Review = { ids: ["RPT-1001"], action: "viewed" };
    let screen = reviewStarted(reviewStarted({ list: [toReport(row)], changes: [] }, view), star);
    expect(hasStar(screen)).toBe(true);
    screen = newListArrived(reviewSaved(screen, view), list(false));
    expect(hasStar(screen)).toBe(true);
  });

  test("viewed could not be saved: then the star after it doesn't show either", () => {
    const view: Review = { ids: ["RPT-1001"], action: "viewed" };
    const screen = reviewFailed(reviewStarted(reviewStarted({ list: [toReport(row)], changes: [] }, view), star), view);
    expect(hasStar(screen)).toBe(false);
  });

  test("two fast presses that both fail: back to what the server has", () => {
    const screen = reviewFailed(reviewFailed(reviewStarted(reviewStarted(start(true), unstar), star), unstar), star);
    expect(hasStar(screen)).toBe(true);
    expect(screen.changes).toEqual([]);
  });
});
