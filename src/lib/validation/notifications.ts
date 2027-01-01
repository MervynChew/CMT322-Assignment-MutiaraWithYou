import { z } from "zod";
import type { Notifications } from "@/lib/types";

/**
 * Notification switches, saved as two columns in `profiles`
 * (supabase/migrations/20261226090323_add_notification_settings.sql). That table also has
 * notify_whatsapp and notify_sms: the team cancelled both, so the app no longer reads them.
 */

/** The database column for each switch. */
export const NOTIFICATION_COLUMNS = {
  email: "notify_email",
  smartLocation: "smart_location",
} as const satisfies Record<keyof Notifications, string>;

/** The two columns, ready for a Supabase `select(...)`. */
export const NOTIFICATION_SELECT = Object.values(NOTIFICATION_COLUMNS).join(", ");

/** The same defaults as the database gives a new account: only email on. */
export const NOTIFICATION_DEFAULTS: Notifications = { email: true, smartLocation: false };

/**
 * One switch change from the browser: which switch, and on or off. Only these two keys exist,
 * so nobody can use this to change another column (like `role`). Extra fields are dropped.
 */
export const notificationChangeSchema = z.object({
  key: z.enum(["email", "smartLocation"]),
  value: z.boolean(),
});
export type NotificationChange = z.infer<typeof notificationChangeSchema>;

export const ADMIN_EMAIL_ONLY = "Admins get email alerts for new reports only.";
export const EMAIL_NEEDED = "Your account has no email address.";

/** The signed-in person, as the server read them from the database (never from the browser). */
export type SwitchOwner = { role: "public" | "admin"; email: string };

/**
 * Why this switch may not be turned on, or null when it may. The rules:
 * - Turning a switch off is always allowed.
 * - Admins get only email (one for each new citizen report). Smart location is for citizens.
 * - Email needs an email address.
 */
export function notificationChangeProblem(change: NotificationChange, owner: SwitchOwner): string | null {
  if (!change.value) return null;
  if (owner.role === "admin" && change.key !== "email") return ADMIN_EMAIL_ONLY;
  if (change.key === "email" && !owner.email.trim()) return EMAIL_NEEDED;
  return null;
}

/** The database change for one switch: exactly one column, for example `{ notify_email: true }`. */
export function toNotificationUpdate(change: NotificationChange): Record<string, boolean> {
  return { [NOTIFICATION_COLUMNS[change.key]]: change.value };
}

// Each column on its own: a missing or odd value becomes the default instead of failing,
// because a switch must never sign someone out or break their profile.
const columnsSchema = z.object({
  notify_email: z.boolean().catch(NOTIFICATION_DEFAULTS.email),
  smart_location: z.boolean().catch(NOTIFICATION_DEFAULTS.smartLocation),
});

/** Turns a profiles row (or part of one) into the two switches. No row gives the defaults. */
export function notificationsFromRow(row: unknown): Notifications {
  const parsed = columnsSchema.safeParse(row);
  if (!parsed.success) return { ...NOTIFICATION_DEFAULTS };
  return { email: parsed.data.notify_email, smartLocation: parsed.data.smart_location };
}
