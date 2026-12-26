import { z } from "zod";
import type { Notifications } from "@/lib/types";

/**
 * Notification switches, saved as four columns in `profiles`
 * (supabase/migrations/20261226090323_add_notification_settings.sql).
 */

/** The database column for each switch. */
export const NOTIFICATION_COLUMNS = {
  email: "notify_email",
  whatsapp: "notify_whatsapp",
  sms: "notify_sms",
  smartLocation: "smart_location",
} as const satisfies Record<keyof Notifications, string>;

/** The four columns, ready for a Supabase `select(...)`. */
export const NOTIFICATION_SELECT = Object.values(NOTIFICATION_COLUMNS).join(", ");

/** The same defaults as the database gives a new account: only email on. */
export const NOTIFICATION_DEFAULTS: Notifications = { email: true, whatsapp: false, sms: false, smartLocation: false };

/**
 * One switch change from the browser: which switch, and on or off. Only these four keys exist,
 * so nobody can use this to change another column (like `role`). Extra fields are dropped.
 */
export const notificationChangeSchema = z.object({
  key: z.enum(["email", "whatsapp", "sms", "smartLocation"]),
  value: z.boolean(),
});
export type NotificationChange = z.infer<typeof notificationChangeSchema>;

export const ADMIN_EMAIL_ONLY = "Admins get email alerts for new reports only.";
export const PHONE_NEEDED = "Add a phone number first.";
export const EMAIL_NEEDED = "Your account has no email address.";

/** The signed-in person, as the server read them from the database (never from the browser). */
export type SwitchOwner = { role: "public" | "admin"; email: string; phone: string };

/**
 * Why this switch may not be turned on, or null when it may. The rules:
 * - Turning a switch off is always allowed.
 * - Admins get only email (one for each new citizen report). WhatsApp, SMS and Smart location are for citizens.
 * - WhatsApp and SMS need a phone number in the profile; email needs an email address.
 */
export function notificationChangeProblem(change: NotificationChange, owner: SwitchOwner): string | null {
  if (!change.value) return null;
  if (owner.role === "admin" && change.key !== "email") return ADMIN_EMAIL_ONLY;
  if ((change.key === "whatsapp" || change.key === "sms") && !owner.phone.trim()) return PHONE_NEEDED;
  if (change.key === "email" && !owner.email.trim()) return EMAIL_NEEDED;
  return null;
}

/** The database change for one switch: exactly one column, for example `{ notify_sms: true }`. */
export function toNotificationUpdate(change: NotificationChange): Record<string, boolean> {
  return { [NOTIFICATION_COLUMNS[change.key]]: change.value };
}

// Each column on its own: a missing or odd value becomes the default instead of failing,
// because a switch must never sign someone out or break their profile.
const columnsSchema = z.object({
  notify_email: z.boolean().catch(NOTIFICATION_DEFAULTS.email),
  notify_whatsapp: z.boolean().catch(NOTIFICATION_DEFAULTS.whatsapp),
  notify_sms: z.boolean().catch(NOTIFICATION_DEFAULTS.sms),
  smart_location: z.boolean().catch(NOTIFICATION_DEFAULTS.smartLocation),
});

/** Turns a profiles row (or part of one) into the four switches. No row gives the defaults. */
export function notificationsFromRow(row: unknown): Notifications {
  const parsed = columnsSchema.safeParse(row);
  if (!parsed.success) return { ...NOTIFICATION_DEFAULTS };
  return {
    email: parsed.data.notify_email,
    whatsapp: parsed.data.notify_whatsapp,
    sms: parsed.data.notify_sms,
    smartLocation: parsed.data.smart_location,
  };
}
