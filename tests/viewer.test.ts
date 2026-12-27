import { describe, expect, test } from "bun:test";
import { GUEST, syncViewerUser, toViewer } from "@/lib/auth/viewer";
import type { User } from "@/lib/types";

const id = "aaaaaaaa-0000-4000-8000-000000000001";
const claims = { sub: id, email: "aisyah@example.com" };
// created_at as Supabase sends it: a timestamptz with microseconds and a +00:00 offset.
const joined = "2026-12-21T17:58:36.123456+00:00";
// The four saved switches, with some changed from the defaults, so the test can see them come through.
const switchColumns = { notify_email: true, notify_whatsapp: true, notify_sms: false, smart_location: true };
const switches = { email: true, whatsapp: true, sms: false, smartLocation: true };
// The areas they follow, as Supabase sends them along with the profile row.
const areaRows = { area_subscriptions: [{ area_id: "jelutong" }, { area_id: "bayan-baru" }] };
const citizenRow = { full_name: "Aisyah Rahman", phone: "+60 12-345 6789", role: "public", created_at: joined, ...switchColumns, ...areaRows };

describe("toViewer", () => {
  test("no verified login means a guest", () => {
    expect(toViewer(null, citizenRow)).toEqual(GUEST);
  });

  test("a citizen's login and profile become a citizen viewer", () => {
    expect(toViewer(claims, citizenRow)).toEqual({
      role: "public",
      id,
      name: "Aisyah Rahman",
      email: "aisyah@example.com",
      phone: "+60 12-345 6789",
      memberSince: joined,
      notifications: switches,
      followedAreas: ["jelutong", "bayan-baru"],
    });
  });

  test("a row without the switch columns still signs the person in, with the default switches", () => {
    // A row as it looked before the switch columns were added.
    const oldRow = { full_name: "Aisyah Rahman", phone: "+60 12-345 6789", role: "public", created_at: joined };
    const viewer = toViewer(claims, oldRow);
    expect(viewer.role).toBe("public");
    expect(viewer).toMatchObject({ notifications: { email: true, whatsapp: false, sms: false, smartLocation: false } });
  });

  test("a row read without the areas still signs the person in, with no areas followed", () => {
    const viewer = toViewer(claims, { ...citizenRow, area_subscriptions: undefined });
    expect(viewer.role).toBe("public");
    expect(viewer).toMatchObject({ followedAreas: [] });
  });

  test("the sign-up date comes from the profile row's created_at", () => {
    expect(toViewer(claims, citizenRow)).toMatchObject({ memberSince: joined });
  });

  test.each([
    ["missing", undefined],
    ["empty", null],
    ["unreadable", "yesterday"],
  ])("a sign-up date that is %s never signs the person out: it just becomes null", (_label, createdAt) => {
    const viewer = toViewer(claims, { ...citizenRow, created_at: createdAt });
    expect(viewer.role).toBe("public");
    expect(viewer).toMatchObject({ memberSince: null });
  });

  test("the role comes from the profile row, so an admin row makes an admin", () => {
    expect(toViewer(claims, { ...citizenRow, role: "admin" }).role).toBe("admin");
  });

  test("a missing phone becomes an empty text", () => {
    expect(toViewer(claims, { ...citizenRow, phone: null })).toMatchObject({ phone: "" });
  });

  test("a login without a profile row is treated as a guest", () => {
    expect(toViewer(claims, null)).toEqual(GUEST);
  });

  test("an unknown role is treated as a guest, never as admin", () => {
    expect(toViewer(claims, { ...citizenRow, role: "superuser" })).toEqual(GUEST);
  });

  test("a login without a user id is treated as a guest", () => {
    expect(toViewer({ email: "aisyah@example.com" }, citizenRow)).toEqual(GUEST);
  });
});

describe("syncViewerUser", () => {
  const seedUser: User = {
    id: "u-aisyah",
    name: "Seed Citizen",
    email: "seed@example.com",
    phone: "",
    subscriptions: ["jelutong"],
    notifications: { email: true, whatsapp: false, sms: false, smartLocation: false },
  };
  const viewer = toViewer(claims, citizenRow);

  test("a signed-in person who is new on this screen is added with their saved switches and areas", () => {
    const users = syncViewerUser([seedUser], viewer);
    expect(users).toHaveLength(2);
    expect(users[1]).toEqual({
      id,
      name: "Aisyah Rahman",
      email: "aisyah@example.com",
      phone: "+60 12-345 6789",
      subscriptions: ["jelutong", "bayan-baru"],
      notifications: switches,
    });
  });

  test("a known person gets the server's name, email, phone, switches and areas", () => {
    // The screen still holds old switches and an old area; the database's saved ones must win.
    const old: User = { ...seedUser, id, name: "Old Name", subscriptions: ["gelugor"] };
    const [user] = syncViewerUser([old], viewer);
    expect(user.name).toBe("Aisyah Rahman");
    expect(user.phone).toBe("+60 12-345 6789");
    expect(user.notifications).toEqual(switches);
    expect(user.subscriptions).toEqual(["jelutong", "bayan-baru"]);
  });

  test("when someone else signs in, the previous person's account leaves the screen data", () => {
    const previous: User = { ...seedUser, id: "bbbbbbbb-0000-4000-8000-000000000002", name: "Previous Person" };
    const users = syncViewerUser([seedUser, previous], viewer);
    expect(users.map((u) => u.id)).toEqual(["u-aisyah", id]);
  });

  test("after sign-out, real accounts leave the screen data and the sample users stay", () => {
    const users = syncViewerUser(syncViewerUser([seedUser], viewer), GUEST);
    expect(users).toEqual([seedUser]);
  });
});
