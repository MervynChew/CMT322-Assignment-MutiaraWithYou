/**
 * The shared look of our emails: the frame, the small boxes and the button. It looks like the
 * announcement window on the website. The styles are inside the tags and the boxes are tables, because
 * mail apps ignore style sheets and newer layouts. There are no pictures: many mail apps block them.
 */

/** People type titles, texts and names. In HTML, "<" must stay just a character. */
export const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The subject is one line of the head of an email, so it may not hold a line break. */
export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** What every table for layout needs. "presentation" tells a screen reader that it is not a table of data. */
export const TABLE = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
const PILL = "display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;line-height:1.4;font-weight:bold";

/** One box with a small label and its value under it, as on the website. */
const factBox = ([label, value]: Fact) =>
  `<td valign="top" style="padding:12px 16px;font-size:14px;line-height:1.45"><span style="font-size:12px;color:#475569">${label}</span><br><strong style="word-break:break-word">${escapeHtml(value)}</strong></td>`;

export type Fact = [label: string, value: string];

/** The light blue box with the facts, side by side. Each inner list is one row. */
export const factTable = (rows: Fact[][]) =>
  `<table ${TABLE} style="margin:0 0 20px;background:#eff6ff;border:1px solid #dbeafe;border-radius:14px;border-collapse:separate;table-layout:fixed;color:#0f172a">${rows.map((row) => `<tr>${row.map(factBox).join("")}</tr>`).join("")}</table>`;

export const mainButton = (label: string, url: string) =>
  `<p style="margin:24px 0 0;text-align:center"><a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 28px;border-radius:999px;background:#1e40af;color:#ffffff;font-weight:bold;text-decoration:none">${label}</a></p>`;

/**
 * The whole email as HTML. `content` is HTML that is already safe; everything else is plain text and is
 * made safe here.
 */
export function emailPage(email: {
  subject: string;
  /** The inbox shows these first words next to the subject. Hidden in the email itself. */
  preview: string;
  /** The colours of the band at the top, from left to right. */
  colors: { from: string; to: string };
  /** The white label in the band, and the one with only a border. */
  label: string;
  tag: string;
  heading: string;
  content: string;
  /** Why this person gets the email, and the page where they can turn it off. */
  why: string;
  settingsUrl: string;
}): string {
  const { from, to } = email.colors;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(email.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#eff6ff">
<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(email.preview)}</div>
<div style="padding:24px 12px;background:#eff6ff;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:560px;margin:0 auto">
<p style="margin:0 0 16px;text-align:center;font-size:17px"><strong>Mutiara</strong> <span style="color:#1d4ed8">with you</span></p>
<div style="background:#ffffff;border:1px solid #dbeafe;border-radius:20px;overflow:hidden">
<div style="padding:24px;background-color:${from};background-image:linear-gradient(135deg,${from},${to});color:#ffffff">
<span style="${PILL};background:#ffffff;color:${from}">${escapeHtml(email.label)}</span>&nbsp;
<span style="${PILL};border:1px solid #ffffff;padding:3px 12px">${escapeHtml(email.tag)}</span>
<h1 style="margin:16px 0 0;font-size:24px;line-height:1.3;word-break:break-word">${escapeHtml(email.heading)}</h1>
</div>
<div style="padding:24px;font-size:15px;line-height:1.65;color:#334155">
${email.content}
</div>
</div>
<p style="margin:16px 12px 0;text-align:center;font-size:12px;line-height:1.6;color:#475569">${escapeHtml(email.why)} <a href="${escapeHtml(email.settingsUrl)}" style="color:#1e40af">Turn them off here</a>.</p>
</div>
</div>
</body>
</html>`;
}
