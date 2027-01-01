import { describe, expect, test } from "bun:test";
import {
  ADMIN_EMAIL_ONLY,
  EMAIL_NEEDED,
  NOTIFICATION_DEFAULTS,
  NOTIFICATION_SELECT,
  notificationChangeProblem,
  notificationChangeSchema,
  notificationsFromRow,
  toNotificationUpdate,
} from "@/lib/validation/notifications";

const KEYS = ["email", "smartLocation"] as const;
const EMAIL = "aisyah@example.com";
const citizen = { role: "public", email: EMAIL } as const;
const admin = { role: "admin", email: EMAIL } as const;

describe("notificationChangeProblem: a switch turns on only when the profile has what it needs", () => {
  test.each(KEYS)("turning %s off is always allowed, also for an admin", (key) => {
    expect(notificationChangeProblem({ key, value: false }, admin)).toBeNull();
    expect(notificationChangeProblem({ key, value: false }, citizen)).toBeNull();
  });

  test("an admin can turn on email (for new citizen reports)", () => {
    expect(notificationChangeProblem({ key: "email", value: true }, admin)).toBeNull();
  });

  test("an admin cannot turn on smart location", () => {
    expect(notificationChangeProblem({ key: "smartLocation", value: true }, admin)).toBe(ADMIN_EMAIL_ONLY);
  });

  test.each(KEYS)("a citizen can turn on %s", (key) => {
    expect(notificationChangeProblem({ key, value: true }, citizen)).toBeNull();
  });

  test("email cannot be turned on for an account with no email address", () => {
    expect(notificationChangeProblem({ key: "email", value: true }, { ...citizen, email: "" })).toBe(EMAIL_NEEDED);
    expect(notificationChangeProblem({ key: "email", value: true }, { ...admin, email: "" })).toBe(EMAIL_NEEDED);
  });
});

describe("notificationChangeSchema: one switch at a time", () => {
  test.each(KEYS)("%s may be turned on or off", (key) => {
    expect(notificationChangeSchema.safeParse({ key, value: true }).success).toBe(true);
    expect(notificationChangeSchema.safeParse({ key, value: false }).success).toBe(true);
  });

  // SMS and WhatsApp were planned, but the team cancelled both.
  test.each(["sms", "whatsapp", "notify_whatsapp", "role", "notify_email", "full_name", ""])("'%s' is not a switch, so it is refused", (key) => {
    expect(notificationChangeSchema.safeParse({ key, value: true }).success).toBe(false);
  });

  test.each(["true", 1, null, undefined])("the value must be true or false, not %s", (value) => {
    expect(notificationChangeSchema.safeParse({ key: "smartLocation", value }).success).toBe(false);
  });

  test("extra fields such as another person's id or a role are dropped", () => {
    const result = notificationChangeSchema.safeParse({ key: "smartLocation", value: true, id: "someone-else", role: "admin" });
    expect(result.data).toEqual({ key: "smartLocation", value: true });
  });
});

describe("toNotificationUpdate: each switch changes only its own column", () => {
  test.each([
    ["email", "notify_email"],
    ["smartLocation", "smart_location"],
  ] as const)("%s changes %s and nothing else", (key, column) => {
    expect(toNotificationUpdate({ key, value: true })).toEqual({ [column]: true });
    expect(toNotificationUpdate({ key, value: false })).toEqual({ [column]: false });
  });
});

test("the columns we read back are exactly the two switches", () => {
  expect(NOTIFICATION_SELECT).toBe("notify_email, smart_location");
});

describe("notificationsFromRow: database columns to switches", () => {
  test("a saved row becomes the two switches", () => {
    expect(notificationsFromRow({ notify_email: false, smart_location: true })).toEqual({ email: false, smartLocation: true });
  });

  test("a missing column uses the new-account default", () => {
    expect(notificationsFromRow({ smart_location: true })).toEqual({ ...NOTIFICATION_DEFAULTS, smartLocation: true });
  });

  test("an odd value uses the default, never an error", () => {
    expect(notificationsFromRow({ notify_email: "yes", smart_location: null })).toEqual(NOTIFICATION_DEFAULTS);
  });

  test.each([null, undefined, "row", 42])("no row at all (%s) gives the defaults", (row) => {
    expect(notificationsFromRow(row)).toEqual(NOTIFICATION_DEFAULTS);
  });

  test("the defaults are the same as the database's: only email on", () => {
    expect(NOTIFICATION_DEFAULTS).toEqual({ email: true, smartLocation: false });
  });
});
