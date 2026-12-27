import { describe, expect, test } from "bun:test";
import { formatDate, malaysiaDay, malaysiaMidnight } from "@/lib/time";
import { readFeed, toAnnouncement, type AnnouncementRow } from "@/lib/data/announcement-feed";

// Announcements come from the database table public.announcements. These tests check how one row
// becomes the Announcement shape the screens already use (src/lib/types.ts).
const row: AnnouncementRow = {
  id: "5f0c2b1e-9a77-4d3e-8c1a-2b6f0e4d9a10",
  title: "Night closure: Lim Chong Eu southbound",
  body: "Two southbound lanes near Jelutong close nightly from 10 PM to 6 AM.",
  priority: "urgent",
  period_start: "2027-01-05",
  period_end: "2027-01-10",
  pdf_path: "1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b.pdf",
  pdf_name: "Traffic plan.pdf",
  author_name: "Aisyah Rahman",
  area_ids: ["jelutong", "gelugor"],
  // Postgres sends six digits after the seconds (microseconds).
  created_at: "2026-12-27T02:30:15.123456+00:00",
};
const publicUrl = (path: string) => `https://example.supabase.co/storage/v1/object/public/announcement-pdfs/${path}`;

describe("malaysiaMidnight: a stored day (no time) becomes the start of that day in Malaysia", () => {
  test("5 Jan 2027 starts at 4 PM on 4 Jan in UTC, because Malaysia is 8 hours ahead", () => {
    expect(malaysiaMidnight("2027-01-05")).toBe("2027-01-04T16:00:00.000Z");
  });

  test("so the screens still show the day the admin picked", () => {
    expect(formatDate(malaysiaMidnight("2027-01-05"))).toBe("5 Jan 2027");
    expect(formatDate(malaysiaMidnight("2027-12-31"))).toBe("31 Dec 2027");
  });

  test("malaysiaDay goes back the other way, so the edit form shows the same day again", () => {
    expect(malaysiaDay("2027-01-04T16:00:00.000Z")).toBe("2027-01-05");
    expect(malaysiaDay(malaysiaMidnight("2027-12-31"))).toBe("2027-12-31");
    // 11 PM on 4 Jan in London is already 7 AM on 5 Jan in Penang.
    expect(malaysiaDay("2027-01-04T23:00:00.000Z")).toBe("2027-01-05");
  });
});

describe("toAnnouncement: one database row becomes one Announcement", () => {
  test("every column goes to its field, and the PDF gets its public link", () => {
    expect(toAnnouncement(row, publicUrl)).toEqual({
      id: "5f0c2b1e-9a77-4d3e-8c1a-2b6f0e4d9a10",
      title: "Night closure: Lim Chong Eu southbound",
      body: "Two southbound lanes near Jelutong close nightly from 10 PM to 6 AM.",
      priority: "urgent",
      date: "2026-12-27T02:30:15.123Z",
      periodStart: "2027-01-04T16:00:00.000Z",
      periodEnd: "2027-01-09T16:00:00.000Z",
      pdfName: "Traffic plan.pdf",
      pdfUrl: "https://example.supabase.co/storage/v1/object/public/announcement-pdfs/1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b.pdf",
      author: "Aisyah Rahman",
      areaIds: ["jelutong", "gelugor"],
    });
  });

  test("the posting time is written the same way as the browser's times, so 'new since you looked' compares correctly", () => {
    // The unread badge compares this text with new Date().toISOString().
    expect(toAnnouncement(row, publicUrl).date).toBe(new Date("2026-12-27T02:30:15.123Z").toISOString());
  });

  test("an empty list in the database stays an empty list, which means all areas", () => {
    expect(toAnnouncement({ ...row, area_ids: [] }, publicUrl).areaIds).toEqual([]);
  });

  test("no dates and no PDF leave those fields empty", () => {
    const plain = toAnnouncement({ ...row, period_start: null, period_end: null, pdf_path: null, pdf_name: null }, publicUrl);
    expect(plain.periodStart).toBeUndefined();
    expect(plain.periodEnd).toBeUndefined();
    expect(plain.pdfName).toBeUndefined();
    expect(plain.pdfUrl).toBeUndefined();
  });

  test("a start date without an end date keeps only the start", () => {
    const open = toAnnouncement({ ...row, period_end: null }, publicUrl);
    expect(open.periodStart).toBe("2027-01-04T16:00:00.000Z");
    expect(open.periodEnd).toBeUndefined();
  });
});

describe("readFeed: the list loads, or says it couldn't", () => {
  test("when the database answers, the list is ready", async () => {
    const list = [toAnnouncement(row, publicUrl)];
    expect(await readFeed(async () => list)).toEqual({ status: "ok", announcements: list });
  });

  test("when the database can't be reached, the page gets 'failed' instead of crashing", async () => {
    const feed = await readFeed(async () => {
      throw new Error("fetch failed");
    });
    expect(feed).toEqual({ status: "failed" });
  });
});
