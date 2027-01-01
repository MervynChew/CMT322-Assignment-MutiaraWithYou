import { describe, expect, test } from "bun:test";
import { reportEmail, type ReportEmailRow } from "@/lib/email/report-message";

const row: ReportEmailRow = {
  id: "11111111-0000-4000-8000-000000000001",
  email: "admin@example.com",
  report_id: 1002,
  road: "Jalan Jelutong",
  area_id: "jelutong",
  category: "safety-hazard",
  observed_at: "2027-01-02T01:15:00+00:00", // 9:15 am in Penang
  photos: 2,
};
const write = (change: Partial<ReportEmailRow> = {}) => reportEmail({ ...row, ...change }, "https://mutiara.example");

describe("reportEmail: what the admin reads", () => {
  test("the subject says what it is, the problem and the road", () => {
    expect(write().subject).toBe("New citizen report: Safety hazard, Jalan Jelutong");
    expect(write().to).toBe("admin@example.com");
  });

  test("the facts are in it: number, road, area, problem, time in Penang and photos", () => {
    const { text, html } = write();
    for (const part of [text, html]) {
      for (const fact of ["RPT-1002", "Jalan Jelutong", "Jelutong", "Safety hazard", "2 Jan, 9:15 am"]) expect(part).toContain(fact);
    }
    expect(text).toContain("Photos: 2");
  });

  test("the button opens this report", () => {
    const { text, html } = write();
    expect(html).toContain('href="https://mutiara.example/admin/reports?ticket=RPT-1002"');
    expect(text).toContain("https://mutiara.example/admin/reports?ticket=RPT-1002");
  });

  test("it says that the text is on the website, and speaks of photos only when there are some", () => {
    expect(write().text).toContain("Open the report to read what the citizen wrote and see the photos.");
    for (const part of [write({ photos: 0 }).text, write({ photos: 0 }).html]) {
      expect(part).toContain("Open the report to read what the citizen wrote.");
      expect(part).not.toContain("see the photos");
    }
  });

  test("it says how to stop the emails, with a link to the admin profile", () => {
    const { text, html } = write();
    for (const part of [text, html]) expect(part).toContain("https://mutiara.example/admin/profile");
  });

  test("a road name can never become HTML, or add its own line to the head of the email", () => {
    const { html, subject } = write({ road: `<img src=x>\r\nBcc: someone@example.com` });
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x&gt;");
    expect(subject).toBe("New citizen report: Safety hazard, <img src=x> Bcc: someone@example.com");
  });

  test("the inbox shows the place and the time next to the subject", () => {
    const html = write().html;
    const words = html.slice(html.indexOf("<body")).replace(/<[^>]*>/g, "").trim();
    expect(words).toStartWith("Jelutong · Seen 2 Jan, 9:15 am · 2 photos");
  });
});
