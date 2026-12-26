import type { NotificationResult } from "@/lib/actions/profile";
import type { Notifications } from "@/lib/types";

type Key = keyof Notifications;

export const OFFLINE = "We can't reach our server. Check your connection and try again.";

type Parts = {
  /** Shows one switch on screen (the store's setNotification). */
  show: (key: Key, value: boolean) => void;
  /** Saves it on the server (the updateNotification Server Action). */
  save: (change: { key: Key; value: boolean }) => Promise<NotificationResult>;
  /** Tells the person it failed (a toast). */
  fail: (message: string) => void;
};

/**
 * Saves notification switches. A tap moves the switch at once, then the server saves it:
 * - saved: the switch shows what the database now holds;
 * - refused or no connection: the switch flips back and a message says why;
 * - two quick taps on one switch: only the newest tap's answer counts, so the last tap wins.
 * Resolves true only when this tap was saved and is still the newest one.
 */
export function createNotificationSaver({ show, save, fail }: Parts) {
  let taps = 0;
  const newest: Partial<Record<Key, number>> = {};

  return async function saveNotification(key: Key, value: boolean): Promise<boolean> {
    const tap = ++taps;
    newest[key] = tap;
    show(key, value);

    let result: NotificationResult;
    try {
      result = await save({ key, value });
    } catch {
      result = { ok: false, error: OFFLINE };
    }

    // A newer tap on this switch is in charge now: its answer decides what shows.
    if (newest[key] !== tap) return false;
    if (!result.ok) {
      show(key, !value);
      fail(result.error);
      return false;
    }
    // Only this switch: the answer may hold an old value for a switch tapped just after.
    show(key, result.notifications[key]);
    return true;
  };
}
