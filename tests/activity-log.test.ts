import { describe, expect, test } from "bun:test";
import { ACTIVITY_COLUMNS, readActivity, toActivityItem, type ActivityRow } from "@/lib/data/activity-feed";
import { STATION_STAGES } from "@/lib/stations";

const row = { id: 7, subject: "roadblock", action: "added", title: "Jalan Jelutong", stage: null, admin_name: "Aisyah", created_at: "2027-01-02T04:05:06.789+00:00" } satisfies ActivityRow;

describe("toActivityItem: one line of the log in words", () => {
  test.each<[string, Partial<ActivityRow>]>([
    ["Roadblock added: Jalan Jelutong", {}],
    ["Roadblock edited: Jalan Jelutong", { action: "edited" }],
    ["Roadblock marked as done: Jalan Jelutong", { action: "done" }],
    ["Roadblock removed: Jalan Jelutong", { action: "removed" }],
    ["Roadblock restored: Jalan Jelutong", { action: "restored" }],
    ["Announcement published: Night works", { subject: "announcement", action: "published", title: "Night works" }],
    ["Announcement edited: Night works", { subject: "announcement", action: "edited", title: "Night works" }],
    ["Announcement deleted: Night works", { subject: "announcement", action: "deleted", title: "Night works" }],
    ["Sungai Dua station: Foundation Works", { subject: "station", action: "stage", title: "Sungai Dua", stage: 1 }],
    ["Sungai Dua station: stage cleared", { subject: "station", action: "cleared", title: "Sungai Dua" }],
  ])("%s", (text, change) => {
    expect(toActivityItem({ ...row, ...change } as ActivityRow).text).toBe(text);
  });

  test("with who did it, when, and what it is about", () => {
    expect(toActivityItem(row)).toEqual({
      id: 7, subject: "roadblock", text: "Roadblock added: Jalan Jelutong", adminName: "Aisyah", at: "2027-01-02T04:05:06.789Z",
    });
  });

  test("every stage has a name", () => {
    STATION_STAGES.forEach((name, stage) => {
      expect(toActivityItem({ ...row, subject: "station", action: "stage", title: "Sungai Dua", stage }).text).toBe(`Sungai Dua station: ${name}`);
    });
  });

  test("the app knows every action that the database can write", async () => {
    const files = [...new Bun.Glob("supabase/migrations/*_create_activity_log.sql").scanSync(".")];
    expect(files).toHaveLength(1);
    const sql = await Bun.file(files[0]).text();
    const pairs = [...sql.matchAll(/subject = '(\w+)' and action in \(([^)]+)\)/g)].flatMap(([, subject, list]) =>
      [...list.matchAll(/'(\w+)'/g)].map(([, action]) => ({ subject, action })),
    );
    expect(pairs).toHaveLength(10);
    for (const pair of pairs) {
      const { text } = toActivityItem({ ...row, ...pair, stage: pair.action === "stage" ? 0 : null } as ActivityRow);
      expect(text).toContain("Jalan Jelutong");
      expect(text).not.toContain("undefined");
    }
  });
});

test("we never ask for the account id of an admin", () => {
  expect(ACTIVITY_COLUMNS).not.toContain("admin_id");
});

test("readActivity gives the lines, or says that it failed, and never logs details", async () => {
  const items = [toActivityItem(row)];
  expect(await readActivity(async () => items)).toEqual({ status: "ok", items });

  const lines: unknown[] = [];
  const log = console.error;
  console.error = (...line) => void lines.push(line);
  try {
    expect(await readActivity(async () => { throw new Error("Aisyah removed Jalan Jelutong"); })).toEqual({ status: "failed" });
  } finally {
    console.error = log;
  }
  expect(lines).toHaveLength(1);
  expect(JSON.stringify(lines)).not.toContain("Aisyah");
});
