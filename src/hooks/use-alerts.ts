"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { markAlertsRead } from "@/lib/actions/alerts";
import { alertKey, newestAlerts, unreadAlerts } from "@/lib/alerts";
import type { AlertFeed, AnnouncementAlert } from "@/lib/types";

/** Coming back to the tab fires two events at once. This makes one request of them. */
const RELOAD_GAP_MS = 3_000;

/**
 * The alerts for the bell. `feed` is what the server sent with the page. We ask the server for the page
 * again when the person comes back to this tab, and when they open the bell (`reload`).
 * There is no timer: every request restarts the 30-minute idle logout, so a timer would keep someone
 * signed in who has walked away.
 */
export function useAlerts(feed: AlertFeed) {
  const router = useRouter();
  const [shown, setShown] = useState(feed);
  const [prevFeed, setPrevFeed] = useState(feed);
  if (prevFeed !== feed) {
    // The server sent the page again.
    setPrevFeed(feed);
    setShown(newestAlerts(shown, feed));
  }
  /** Alerts this person has opened, so the number goes down before the server has answered. */
  const [pressed, setPressed] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let last = Date.now(); // the page load itself has just read them
    const onReturn = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < RELOAD_GAP_MS) return;
      last = Date.now();
      router.refresh();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [router]);

  const alerts = shown.status === "ok" ? shown.alerts : [];
  const unread = unreadAlerts(alerts, pressed);

  /** Marks these alerts as read. If saving fails, they are unread again and a message says so. */
  const markRead = async (which: AnnouncementAlert[], announcementId: string | null) => {
    const keys = which.map(alertKey);
    if (keys.length === 0) return;
    setPressed((now) => new Set([...now, ...keys]));
    // The list is newest first, so the first one has the latest time.
    const result = await markAlertsRead({ announcementId, upTo: which[0].at }).catch(() => null);
    if (result?.ok) return;
    setPressed((now) => new Set([...now].filter((key) => !keys.includes(key))));
    toast.error(result?.message ?? "We couldn't mark that as read. Check your internet and try again.");
  };

  return {
    shown,
    unread,
    /** Asks for the newest alerts. What is typed or open on the page stays as it is. */
    reload: () => router.refresh(),
    /** Only an unread alert needs saving. */
    markOne: (alert: AnnouncementAlert) => markRead(unread.includes(alert) ? [alert] : [], alert.announcement.id),
    markAll: () => markRead(unread, null),
  };
}
