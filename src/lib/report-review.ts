import type { Report, ReportAction } from "@/lib/types";

/**
 * An admin's review of citizen reports: viewed or pending, and the star for follow-up (FR-04, FR-05).
 * Here is only what the screen needs. The Server Action reviewReports (src/lib/actions/reports.ts)
 * saves it, and the database writes the time and the log.
 */
export const REPORT_ACTIONS = ["viewed", "unviewed", "focused", "unfocused"] as const satisfies readonly ReportAction[];

/** One review: what to do, and the numbers of the reports ("RPT-1001"). */
export type Review = { ids: string[]; action: ReportAction };

/** Is this report already the way the action would make it? */
function isDone(report: Report, action: ReportAction): boolean {
  switch (action) {
    case "viewed": return report.viewed;
    case "unviewed": return !report.viewed;
    case "focused": return !!report.focused;
    case "unfocused": return !report.focused;
  }
}

/**
 * The star rule: a star is only for a viewed report. So a pending report can't get one, and a starred
 * report can't go back to pending. The database refuses it too (migration star_needs_view).
 */
export const STAR_RULE: Partial<Record<ReportAction, string>> = {
  focused: "View the report first, then star it.",
  unviewed: "Remove the star first, then mark it as pending.",
};

/** Why this action is not allowed for this report now, or null when it is fine. */
export function reviewProblem(report: Report, action: ReportAction): string | null {
  const breaksRule = (action === "focused" && !report.viewed) || (action === "unviewed" && !!report.focused);
  return breaksRule ? (STAR_RULE[action] ?? null) : null;
}

/** Splits the chosen reports: the ones the star rule allows, and the ones it refuses. */
export function splitReview(reports: Report[], ids: string[], action: ReportAction): { allowed: string[]; refused: string[] } {
  const chosen = reports.filter((r) => ids.includes(r.id));
  return {
    allowed: chosen.filter((r) => !reviewProblem(r, action)).map((r) => r.id),
    refused: chosen.filter((r) => reviewProblem(r, action)).map((r) => r.id),
  };
}

/** The chosen reports that this action would really change. */
export const needReview = (reports: Report[], ids: string[], action: ReportAction): string[] =>
  reports.filter((r) => ids.includes(r.id) && !isDone(r, action)).map((r) => r.id);

/** The list as it will look after the review: for the screen, while the server is still saving. It never shows what the star rule forbids. */
export function applyReview(reports: Report[], { ids, action }: Review): Report[] {
  const change: Partial<Report> =
    action === "viewed" || action === "unviewed" ? { viewed: action === "viewed" } : { focused: action === "focused" };
  return reports.map((r) => (ids.includes(r.id) && !reviewProblem(r, action) ? { ...r, ...change } : r));
}

/**
 * What an admin page shows: the server's list, plus the reviews that this list doesn't have yet.
 * So a star shows at once, and a star that could not be saved goes away again.
 */
export type ReviewScreen = { list: Report[]; changes: { review: Review; saved: boolean }[] };

export const shownReports = ({ list, changes }: ReviewScreen): Report[] => changes.reduce((reports, c) => applyReview(reports, c.review), list);

/** The admin pressed a button, and the save has just started. */
export const reviewStarted = (screen: ReviewScreen, review: Review): ReviewScreen => ({
  ...screen,
  changes: [...screen.changes, { review, saved: false }],
});

const withoutReview = (screen: ReviewScreen, review: Review): ReviewScreen => ({
  ...screen,
  changes: screen.changes.filter((c) => c.review !== review),
});

/** Not saved: the screen goes back to the server's list. */
export const reviewFailed = withoutReview;

/** Saved. If the server's new list is not here yet, keep the change until it comes, so nothing blinks. */
export const reviewSaved = (screen: ReviewScreen, review: Review): ReviewScreen =>
  needReview(screen.list, review.ids, review.action).length
    ? { ...screen, changes: screen.changes.map((c) => (c.review === review ? { review, saved: true } : c)) }
    : withoutReview(screen, review);

/** The server sent a new list. It has all saved reviews, so only the ones still being saved stay on top. */
export const newListArrived = (screen: ReviewScreen, list: Report[]): ReviewScreen => ({
  list,
  changes: screen.changes.filter((c) => !c.saved),
});
