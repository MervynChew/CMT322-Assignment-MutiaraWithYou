import { areaText } from "@/lib/areas";
import { malaysiaMidnight, periodText } from "@/lib/time";
import { emailPage, escapeHtml, factTable, mainButton, oneLine, TABLE, type Fact } from "./layout";

/** One waiting email, as the database function take_alert_emails gives it (migration create_alert_emails). */
export type AlertEmailRow = {
  id: string;
  kind: "new" | "updated";
  email: string;
  full_name: string;
  title: string;
  body: string;
  priority: "urgent" | "important" | "info";
  area_ids: string[];
  period_start: string | null;
  period_end: string | null;
  pdf_path: string | null;
  pdf_name: string | null;
};

const HEADLINE = { new: "New announcement", updated: "Announcement updated" };
const CHANGED = "This announcement was changed. Here is the latest version.";
/** The colours of the announcement window on the website. Amber is a bit darker here, so white text is easy to read on it. */
const PRIORITY = {
  urgent: { label: "Urgent", from: "#dc2626", to: "#e11d48" },
  important: { label: "Important", from: "#b45309", to: "#c2410c" },
  info: { label: "Info", from: "#1e40af", to: "#2563eb" },
};

/** Cuts a long file name in the middle: the start says what it is, and the end often holds the date and ".pdf". */
function shortName(name: string): string {
  const letters = Array.from(name); // whole characters, so an emoji is never cut in half
  return letters.length <= 34 ? name : `${letters.slice(0, 20).join("").trimEnd()}…${letters.slice(-12).join("").trimStart()}`;
}

/** The red card with the PDF's name and a button. */
const pdfCard = (pdf: { name: string; url: string }) => `<table ${TABLE} style="margin:20px 0 0;border:1px solid #fecaca;border-radius:14px;border-collapse:separate;background:#fef2f2"><tr>
<td width="40" style="padding:12px 0 12px 12px"><div style="width:40px;height:40px;border-radius:10px;background:#dc2626;color:#ffffff;font-size:11px;line-height:40px;font-weight:bold;text-align:center">PDF</div></td>
<td style="padding:12px;font-size:14px;line-height:1.4;color:#0f172a;word-break:break-word">${escapeHtml(shortName(pdf.name))}</td>
<td align="right" style="padding:12px 12px 12px 0;white-space:nowrap"><a href="${escapeHtml(pdf.url)}" style="display:inline-block;padding:8px 16px;border:1px solid #1e40af;border-radius:999px;background:#ffffff;color:#1e40af;font-size:13px;font-weight:bold;text-decoration:none">View PDF</a></td>
</tr></table>\n`;

/**
 * Writes the email for one person about one announcement: once as plain text and once as HTML (mail
 * apps choose).
 */
export function alertEmail(row: AlertEmailRow, links: { site: string; publicUrl: (path: string) => string }) {
  const headline = HEADLINE[row.kind];
  const period = periodText({
    periodStart: row.period_start ? malaysiaMidnight(row.period_start) : undefined,
    periodEnd: row.period_end ? malaysiaMidnight(row.period_end) : undefined,
  });
  const priority = PRIORITY[row.priority];
  const place = areaText(row.area_ids);
  const subject = `${headline}: ${oneLine(row.title)}`;
  const pdf = row.pdf_path && row.pdf_name ? { name: row.pdf_name, url: links.publicUrl(row.pdf_path) } : null;
  const profile = `${links.site}/profile`;
  const why = "You get this email because Email and Smart location alerts are on in your profile.";

  const text = [
    `Hi ${row.full_name},`,
    `${headline}: ${row.title}`,
    ...(row.kind === "updated" ? [CHANGED] : []),
    [`Priority: ${priority.label}`, `Affected location: ${place}`, ...(period ? [`Effective period: ${period}`] : [])].join("\n"),
    row.body,
    ...(pdf ? [`PDF: ${pdf.name}\n${pdf.url}`] : []),
    `Open MutiaraWithYou: ${links.site}`,
    `${why} Turn them off here: ${profile}`,
  ].join("\n\n");

  const facts: Fact[] = [["Affected location", place], ...(period ? ([["Effective period", period]] as Fact[]) : [])];
  const html = emailPage({
    subject,
    // Place and dates come first, because the inbox shows only the first words.
    preview: [place, period, Array.from(oneLine(row.body)).slice(0, 120).join("")].filter(Boolean).join(" · "),
    colors: priority,
    label: headline,
    tag: priority.label,
    heading: row.title,
    content: `<p style="margin:0 0 16px;color:#0f172a">Hi ${escapeHtml(row.full_name)},</p>
${row.kind === "updated" ? `<p style="margin:0 0 16px;padding:12px 16px;background:#fffbeb;border:1px solid #fde68a;border-radius:14px;font-size:14px;line-height:1.45;font-weight:bold;color:#92400e">${CHANGED}</p>\n` : ""}${factTable([facts])}
<p style="margin:0;word-break:break-word">${escapeHtml(row.body).replace(/\r?\n/g, "<br>")}</p>
${pdf ? pdfCard(pdf) : ""}${mainButton("Open MutiaraWithYou", links.site)}`,
    why,
    settingsUrl: profile,
  });

  return { to: row.email, subject, text, html };
}
