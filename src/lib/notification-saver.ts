import type { NotificationResult } from "@/lib/actions/profile";
import { createSwitchSaver } from "@/lib/switch-saver";
import type { Notifications } from "@/lib/types";

export { OFFLINE } from "@/lib/switch-saver";

type Key = keyof Notifications;

type Parts = {
  /** Shows one switch on screen (the store's setNotification). */
  show: (key: Key, value: boolean) => void;
  /** Saves it on the server (the updateNotification Server Action). */
  save: (change: { key: Key; value: boolean }) => Promise<NotificationResult>;
  /** Tells the person it failed (a toast). */
  fail: (message: string) => void;
};

/** Saves the notification switches. How a tap, a failure and quick taps work: see switch-saver.ts. */
export function createNotificationSaver({ show, save, fail }: Parts) {
  return createSwitchSaver<Key>({
    show,
    fail,
    save: async (key, value) => {
      const result = await save({ key, value });
      // Only this switch: the answer may hold an old value for a switch tapped just after.
      return result.ok ? { ok: true, value: result.notifications[key] } : result;
    },
  });
}
