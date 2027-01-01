import { areaText } from "@/lib/areas";
import { reportCode } from "@/lib/data/report-feed";
import { REPORT_CATEGORIES } from "@/lib/mock-data";
import { formatDateTime } from "@/lib/time";
import type { ReportCategory } from "@/lib/types";
import { emailPage, factTable, mainButton, oneLine, type Fact } from "./layout";

/** One waiting email, as the database function take_report_emails gives it (migration create_report_emails). */
export type ReportEmailRow = {
  id: string;
  email: string;
  report_id: number;
  road: string;
  area_id: string;
  category: ReportCategory;
  observed_at: string;
  photos: number;
};

/**
 * Writes the email for one admin about one new citizen report, as plain text and as HTML. It never says
 * who sent the report or what they wrote: an inbox is not behind the 6-digit code, our website is.
 */
export function reportEmail(row: ReportEmailRow, site: string) {
  const code = reportCode(row.report_id);
  const problem = REPORT_CATEGORIES.find((c) => c.value === row.category)?.label ?? row.category;
  const area = areaText([row.area_id]);
  const seen = formatDateTime(row.observed_at);
  const subject = `New citizen report: ${problem}, ${oneLine(row.road)}`;
  const facts: Fact[] = [["Area", area], ["Problem", problem], ["Seen", seen], ["Photos", String(row.photos)]];
  const next = `Open the report to read what the citizen wrote${row.photos > 0 ? " and see the photos" : ""}.`;
  const reportUrl = `${site}/admin/reports?ticket=${code}`;
  const settingsUrl = `${site}/admin/profile`;
  const why = 'You get this email because "Email me new citizen reports" is on in your admin profile.';

  const text = [
    `New citizen report ${code}: ${row.road}`,
    facts.map(([label, value]) => `${label}: ${value}`).join("\n"),
    next,
    `Open report: ${reportUrl}`,
    `${why} Turn them off here: ${settingsUrl}`,
  ].join("\n\n");

  const html = emailPage({
    subject,
    preview: [area, `Seen ${seen}`, ...(row.photos > 0 ? [`${row.photos} photo${row.photos === 1 ? "" : "s"}`] : [])].join(" · "),
    colors: { from: "#1e40af", to: "#2563eb" },
    label: "New citizen report",
    tag: code,
    heading: row.road,
    content: `${factTable([facts.slice(0, 2), facts.slice(2)])}\n<p style="margin:0">${next}</p>\n${mainButton("Open report", reportUrl)}`,
    why,
    settingsUrl,
  });

  return { to: row.email, subject, text, html };
}
