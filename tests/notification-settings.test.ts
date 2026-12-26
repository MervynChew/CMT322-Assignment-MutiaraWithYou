import { describe, expect, test } from "bun:test";
import {
  ADMIN_EMAIL_ONLY,
  EMAIL_NEEDED,
  NOTIFICATION_DEFAULTS,
  NOTIFICATION_SELECT,
  PHONE_NEEDED,
  notificationChangeProblem,
  notificationChangeSchema,
  notificationsFromRow,
  toNotificationUpdate,
} from "@/lib/validation/notifications";

const KEYS = ["email", "whatsapp", "sms", "smartLocation"] as const;
const PHONE = "012-345 6789";
const EMAIL = "aisyah@example.com";
const citizen = { role: "public", email: EMAIL, phone: PHONE } as const;
const citizenNoPhone = { ...citizen, phone: "" };
const admin = { role: "admin", email: EMAIL, phone: PHONE } as const;

describe("notificationChangeProblem: a switch turns on only when the profile has what it needs", () => {
  test.each(KEYS)("turning %s off is always allowed, even for an admin with no phone", (key) => {
    expect(notificationChangeProblem({ key, value: false }, { ...admin, phone: "" })).toBeNull();
    expect(notificationChangeProblem({ key, value: false }, citizenNoPhone)).toBeNull();
  });

  test("an admin can turn on email (for new citizen reports)", () => {
    expect(notificationChangeProblem({ key: "email", value: true }, admin)).toBeNull();
  });

  test.each(["whatsapp", "sms", "smartLocation"] as const)("an admin cannot turn on %s, even with a phone", (key) => {
    expect(notificationChangeProblem({ key, value: true }, admin)).toBe(ADMIN_EMAIL_ONLY);
  });

  test.each(["whatsapp", "sms"] as const)("a citizen with a phone can turn on %s", (key) => {
    expect(notificationChangeProblem({ key, value: true }, citizen)).toBeNull();
  });

  test.each(["whatsapp", "sms"] as const)("a citizen without a phone cannot turn on %s", (key) => {
    expect(notificationChangeProblem({ key, value: true }, citizenNoPhone)).toBe(PHONE_NEEDED);
    expect(notificationChangeProblem({ key, value: true }, { ...citizen, phone: "   " })).toBe(PHONE_NEEDED);
  });

  test("a citizen can turn on email and smart location without a phone", () => {
    expect(notificationChangeProblem({ key: "email", value: true }, citizenNoPhone)).toBeNull();
    expect(notificationChangeProblem({ key: "smartLocation", value: true }, citizenNoPhone)).toBeNull();
  });

  test("email cannot be turned on for an account with no email address", () => {
    expect(notificationChangeProblem({ key: "email", value: true }, { ...citizen, email: "" })).toBe(EMAIL_NEEDED);
    expect(notificationChangeProblem({ key: "email", value: true }, { ...admin, email: "" })).toBe(EMAIL_NEEDED);
  });
});

describe("notificationChangeSchema: one switch at a time", () => {
  test.each(["email", "whatsapp", "sms", "smartLocation"])("%s may be turned on or off", (key) => {
    expect(notificationChangeSchema.safeParse({ key, value: true }).success).toBe(true);
    expect(notificationChangeSchema.safeParse({ key, value: false }).success).toBe(true);
  });

  test.each(["role", "notify_email", "full_name", ""])("'%s' is not a switch, so it is refused", (key) => {
    expect(notificationChangeSchema.safeParse({ key, value: true }).success).toBe(false);
  });

  test.each(["true", 1, null, undefined])("the value must be true or false, not %s", (value) => {
    expect(notificationChangeSchema.safeParse({ key: "sms", value }).success).toBe(false);
  });

  test("extra fields such as another person's id or a role are dropped", () => {
    const result = notificationChangeSchema.safeParse({ key: "sms", value: true, id: "someone-else", role: "admin" });
    expect(result.data).toEqual({ key: "sms", value: true });
  });
});

describe("toNotificationUpdate: each switch changes only its own column", () => {
  test.each([
    ["email", "notify_email"],
    ["whatsapp", "notify_whatsapp"],
    ["sms", "notify_sms"],
    ["smartLocation", "smart_location"],
  ] as const)("%s changes %s and nothing else", (key, column) => {
    expect(toNotificationUpdate({ key, value: true })).toEqual({ [column]: true });
    expect(toNotificationUpdate({ key, value: false })).toEqual({ [column]: false });
  });
});

test("the columns we read back are exactly the four switches", () => {
  expect(NOTIFICATION_SELECT).toBe("notify_email, notify_whatsapp, notify_sms, smart_location");
});

describe("notificationsFromRow: database columns to switches", () => {
  test("a saved row becomes the four switches", () => {
    expect(notificationsFromRow({ notify_email: false, notify_whatsapp: true, notify_sms: true, smart_location: true })).toEqual({
      email: false,
      whatsapp: true,
      sms: true,
      smartLocation: true,
    });
  });

  test("a missing column uses the new-account default", () => {
    expect(notificationsFromRow({ notify_sms: true })).toEqual({ ...NOTIFICATION_DEFAULTS, sms: true });
  });

  test("an odd value uses the default, never an error", () => {
    expect(notificationsFromRow({ notify_email: "yes", notify_whatsapp: null, notify_sms: 1, smart_location: "true" })).toEqual(
      NOTIFICATION_DEFAULTS,
    );
  });

  test.each([null, undefined, "row", 42])("no row at all (%s) gives the defaults", (row) => {
    expect(notificationsFromRow(row)).toEqual(NOTIFICATION_DEFAULTS);
  });

  test("the defaults are the same as the database's: only email on", () => {
    expect(NOTIFICATION_DEFAULTS).toEqual({ email: true, whatsapp: false, sms: false, smartLocation: false });
  });
});
