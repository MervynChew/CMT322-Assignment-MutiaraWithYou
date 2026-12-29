"use client";

import { useState } from "react";
import { toast } from "sonner";
import { reviewReports, type ReviewResult } from "@/lib/actions/reports";
import { newListArrived, reviewFailed, reviewSaved, reviewStarted, shownReports, splitReview, STAR_RULE, type Review, type ReviewScreen } from "@/lib/report-review";
import { OFFLINE } from "@/lib/switch-saver";
import type { Report, ReportAction, ReportsFeed } from "@/lib/types";
import { useStore } from "@/store/useStore";

const NO_REPORTS: Report[] = [];

/** Saves a review. Resolves true once the database has it. Reports that break the star rule are left out, with a message. */
export type ReviewReports = (ids: string[], action: ReportAction) => Promise<boolean>;

/**
 * The reports on an admin page, and a way to mark or star them. `feed` is null while the server reads.
 *
 * We don't use React's useOptimistic here: while a save is running, it also holds back every page
 * change, so opening a report would wait for the database.
 */
export function useReportReview(feed: ReportsFeed | null) {
  // Next.js keeps the last pages in memory, hidden. So after an admin signs out, the names and emails
  // must leave this page too.
  const isAdmin = useStore((s) => s.role === "admin");
  const list = isAdmin && feed?.status === "ok" ? feed.reports : NO_REPORTS;

  const [screen, setScreen] = useState<ReviewScreen>({ list, changes: [] });
  // A new list from the server. React's way to follow a prop: change the state while drawing.
  if (screen.list !== list) setScreen(newListArrived(screen, list));

  const reports = shownReports(screen);

  const review: ReviewReports = async (ids, action) => {
    // The buttons look off when the star rule says no, but a press still says why: a phone has no hover text.
    const { allowed, refused } = splitReview(reports, ids, action);
    if (refused.length && ids.length === 1) toast(STAR_RULE[action]);
    else if (refused.length) toast(`${refused.length} report${refused.length === 1 ? "" : "s"} left out`, { description: STAR_RULE[action] });
    if (!allowed.length) return false;

    const change: Review = { ids: allowed, action };
    setScreen((s) => reviewStarted(s, change));
    let result: ReviewResult;
    try {
      result = await reviewReports(change);
    } catch {
      result = { ok: false, message: OFFLINE };
    }
    setScreen((s) => (result.ok ? reviewSaved(s, change) : reviewFailed(s, change)));
    if (!result.ok) toast.error(result.message);
    return result.ok;
  };

  /** Why there are no numbers to show, or null when the list is here. Never call it "0 reports" before that. */
  const waiting = !isAdmin || !feed ? "Loading…" : feed.status === "ok" ? null : "Can't be shown right now.";
  return { reports, waiting, review };
}
