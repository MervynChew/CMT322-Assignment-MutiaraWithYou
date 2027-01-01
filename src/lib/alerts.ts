import type { AlertFeed, AnnouncementAlert, User } from "@/lib/types";

/** Small rules for the bell in the navbar (src/components/layout/alerts-menu.tsx). */

/** One alert at one moment. An edit gives the alert a new time, so it also gets a new key. */
export const alertKey = (alert: AnnouncementAlert) => `${alert.announcement.id}|${alert.at}`;

/**
 * What is not read yet: the number on the bell. `pressed` holds the alerts this person has just
 * opened, so the number goes down at once, without waiting for the server.
 */
export const unreadAlerts = (alerts: AnnouncementAlert[], pressed: ReadonlySet<string>) =>
  alerts.filter((alert) => !alert.read && !pressed.has(alertKey(alert)));

/** Why the bell is empty: the switch is off, no area is chosen, or there is simply nothing yet. */
export function whyNoAlerts(user: Pick<User, "notifications" | "subscriptions">): "off" | "no-areas" | "nothing-yet" {
  if (!user.notifications.smartLocation) return "off";
  return user.subscriptions.length === 0 ? "no-areas" : "nothing-yet";
}

/**
 * Which list to show when the server has sent a new answer. A short failure does not wipe a list that
 * is on the screen; a list of someone else never stays.
 */
export function newestAlerts(shown: AlertFeed, next: AlertFeed): AlertFeed {
  return next.status === "failed" && next.userId === shown.userId ? shown : next;
}
