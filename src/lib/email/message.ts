import { areaText } from "@/lib/areas";
import { malaysiaMidnight, periodText } from "@/lib/time";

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

/** Admins type the title and text, and people type their names. In HTML, "<" must stay just a character. */
const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The subject is one line of the head of an email, so it may not hold a line break. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Cuts a long file name in the middle: the start says what it is, and the end often holds the date and ".pdf". */
function shortName(name: string): string {
  const letters = Array.from(name); // whole characters, so an emoji is never cut in half
  return letters.length <= 34 ? name : `${letters.slice(0, 20).join("").trimEnd()}…${letters.slice(-12).join("").trimStart()}`;
}

/** One box with a small label and its value under it, as on the website. */
const factBox = (label: string, value: string) =>
  `<td valign="top" style="padding:12px 16px;font-size:14px;line-height:1.45"><span style="font-size:12px;color:#475569">${label}</span><br><strong style="word-break:break-word">${escapeHtml(value)}</strong></td>`;

/**
 * Writes the email for one person about one announcement: once as plain text and once as HTML (mail
 * apps choose). The HTML looks like the announcement window on the website. The styles are inside the
 * tags and the boxes are tables, because mail apps ignore style sheets and newer layouts. There are no
 * pictures: many mail apps block them.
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

  // The inbox shows the first words of an email next to its subject, so place and dates come first. Hidden in the email itself.
  const preview = [place, period, Array.from(oneLine(row.body)).slice(0, 120).join("")].filter(Boolean).join(" · ");
  const table = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
  const pill = "display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;line-height:1.4;font-weight:bold";

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#eff6ff">
<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(preview)}</div>
<div style="padding:24px 12px;background:#eff6ff;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:560px;margin:0 auto">
<p style="margin:0 0 16px;text-align:center;font-size:17px"><strong>Mutiara</strong> <span style="color:#1d4ed8">with you</span></p>
<div style="background:#ffffff;border:1px solid #dbeafe;border-radius:20px;overflow:hidden">
<div style="padding:24px;background-color:${priority.from};background-image:linear-gradient(135deg,${priority.from},${priority.to});color:#ffffff">
<span style="${pill};background:#ffffff;color:${priority.from}">${headline}</span>&nbsp;
<span style="${pill};border:1px solid #ffffff;padding:3px 12px">${priority.label}</span>
<h1 style="margin:16px 0 0;font-size:24px;line-height:1.3;word-break:break-word">${escapeHtml(row.title)}</h1>
</div>
<div style="padding:24px;font-size:15px;line-height:1.65;color:#334155">
<p style="margin:0 0 16px;color:#0f172a">Hi ${escapeHtml(row.full_name)},</p>
${row.kind === "updated" ? `<p style="margin:0 0 16px;padding:12px 16px;background:#fffbeb;border:1px solid #fde68a;border-radius:14px;font-size:14px;line-height:1.45;font-weight:bold;color:#92400e">${CHANGED}</p>\n` : ""}<table ${table} style="margin:0 0 20px;background:#eff6ff;border:1px solid #dbeafe;border-radius:14px;border-collapse:separate;table-layout:fixed;color:#0f172a"><tr>${factBox("Affected location", place)}${period ? factBox("Effective period", period) : ""}</tr></table>
<p style="margin:0;word-break:break-word">${escapeHtml(row.body).replace(/\r?\n/g, "<br>")}</p>
${pdf ? `<table ${table} style="margin:20px 0 0;border:1px solid #fecaca;border-radius:14px;border-collapse:separate;background:#fef2f2"><tr>
<td width="40" style="padding:12px 0 12px 12px"><div style="width:40px;height:40px;border-radius:10px;background:#dc2626;color:#ffffff;font-size:11px;line-height:40px;font-weight:bold;text-align:center">PDF</div></td>
<td style="padding:12px;font-size:14px;line-height:1.4;color:#0f172a;word-break:break-word">${escapeHtml(shortName(pdf.name))}</td>
<td align="right" style="padding:12px 12px 12px 0;white-space:nowrap"><a href="${escapeHtml(pdf.url)}" style="display:inline-block;padding:8px 16px;border:1px solid #1e40af;border-radius:999px;background:#ffffff;color:#1e40af;font-size:13px;font-weight:bold;text-decoration:none">View PDF</a></td>
</tr></table>\n` : ""}<p style="margin:24px 0 0;text-align:center"><a href="${escapeHtml(links.site)}" style="display:inline-block;padding:13px 28px;border-radius:999px;background:#1e40af;color:#ffffff;font-weight:bold;text-decoration:none">Open MutiaraWithYou</a></p>
</div>
</div>
<p style="margin:16px 12px 0;text-align:center;font-size:12px;line-height:1.6;color:#475569">${why} <a href="${escapeHtml(profile)}" style="color:#1e40af">Turn them off here</a>.</p>
</div>
</div>
</body>
</html>`;

  return { to: row.email, subject, text, html };
}
