import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { readAlerts, toAlert, type AlertRow } from "@/lib/data/alert-feed";
import { alertKey, newestAlerts, unreadAlerts, whyNoAlerts } from "@/lib/alerts";
import type { AlertFeed, AnnouncementAlert, Notifications, Viewer } from "@/lib/types";
import { alertReaderProblem, parseMarkRead } from "@/lib/validation/alerts";

const ID = "12345678-0000-4000-8000-000000000001";
const OTHER = "12345678-0000-4000-8000-000000000002";
/** As Supabase sends it: six digits after the seconds. */
const AT = "2026-12-29T14:03:12.123456+00:00";

const row: AlertRow = {
  kind: "new",
  created_at: AT,
  read_at: null,
  announcements: {
    id: ID,
    title: "Lane closure at Jelutong",
    body: "One lane is closed at night.",
    priority: "important",
    area_ids: ["jelutong"],
    period_start: null,
    period_end: null,
    pdf_path: null,
    pdf_name: null,
    author_name: "Admin D",
    created_at: "2026-12-28T01:00:00+00:00",
  },
};
const link = (path: string) => `https://files.test/${path}`;
const alert = (change: Partial<AnnouncementAlert> = {}): AnnouncementAlert => ({ ...toAlert(row, link), ...change });

describe("toAlert: one database row → one alert on the screen", () => {
  test("a new announcement, not read yet, with the announcement inside", () => {
    const got = toAlert(row, link);
    expect(got.kind).toBe("new");
    expect(got.read).toBe(false);
    expect(got.announcement.title).toBe("Lane closure at Jelutong");
    expect(got.announcement.areaIds).toEqual(["jelutong"]);
  });

  test("an update that was read", () => {
    const got = toAlert({ ...row, kind: "updated", read_at: AT }, link);
    expect(got.kind).toBe("updated");
    expect(got.read).toBe(true);
  });

  test("the time keeps all six digits: a shorter one would be earlier than the row, and 'mark as read' would miss it", () => {
    expect(toAlert(row, link).at).toBe(AT);
  });
});

describe("alertKey and unreadAlerts: the number on the bell", () => {
  test("counts only what is not read", () => {
    const list = [alert(), alert({ read: true, announcement: { ...alert().announcement, id: OTHER } })];
    expect(unreadAlerts(list, new Set())).toHaveLength(1);
  });

  test("an alert the person just pressed counts as read at once, before the server has answered", () => {
    expect(unreadAlerts([alert()], new Set([alertKey(alert())]))).toHaveLength(0);
  });

  test("when the announcement is edited after that, the alert is unread again", () => {
    const pressed = new Set([alertKey(alert())]);
    const edited = alert({ kind: "updated", at: "2026-12-29T15:00:00.000001+00:00" });
    expect(unreadAlerts([edited], pressed)).toHaveLength(1);
  });
});

describe("whyNoAlerts: what an empty bell tells the person", () => {
  const switches = (smartLocation: boolean): Notifications => ({ email: true, whatsapp: false, smartLocation });

  test("smart location is off: say that first, also when areas are saved", () => {
    expect(whyNoAlerts({ notifications: switches(false), subscriptions: ["jelutong"] })).toBe("off");
  });

  test("on, but no area chosen", () => {
    expect(whyNoAlerts({ notifications: switches(true), subscriptions: [] })).toBe("no-areas");
  });

  test("everything is set: there is just nothing yet", () => {
    expect(whyNoAlerts({ notifications: switches(true), subscriptions: ["jelutong"] })).toBe("nothing-yet");
  });
});

describe("newestAlerts: which list to show when the server has sent a new answer", () => {
  const shown: AlertFeed = { status: "ok", userId: ID, alerts: [alert()] };

  test("a new answer replaces the old one", () => {
    const next: AlertFeed = { status: "ok", userId: ID, alerts: [] };
    expect(newestAlerts(shown, next)).toBe(next);
  });

  test("a short failure does not wipe the list on the screen", () => {
    expect(newestAlerts(shown, { status: "failed", userId: ID })).toBe(shown);
  });

  test("the list of another person never stays on the screen", () => {
    const next: AlertFeed = { status: "failed", userId: OTHER };
    expect(newestAlerts(shown, next)).toBe(next);
  });
});

describe("parseMarkRead: what the browser may send", () => {
  test("one alert, or all of them, up to a time", () => {
    expect(parseMarkRead({ announcementId: ID, upTo: AT })).toEqual({ announcementId: ID, upTo: AT });
    expect(parseMarkRead({ announcementId: null, upTo: AT })).toEqual({ announcementId: null, upTo: AT });
  });

  test("extra fields are dropped, so nobody can name another person", () => {
    expect(parseMarkRead({ announcementId: ID, upTo: AT, userId: OTHER })).toEqual({ announcementId: ID, upTo: AT });
  });

  test.each([
    ["nothing", undefined],
    ["no id at all (it must say null for 'all')", { upTo: AT }],
    ["an id that is not an id", { announcementId: "1 or 1=1", upTo: AT }],
    ["no time", { announcementId: ID }],
    ["a time that is not a time", { announcementId: ID, upTo: "infinity" }],
  ])("refuses %s", (_, input) => {
    expect(parseMarkRead(input)).toBeNull();
  });
});

describe("alertReaderProblem: who has alerts", () => {
  const person = { id: ID, name: "A", email: "", phone: "", memberSince: null, notifications: {} as Notifications, followedAreas: [] };

  test("only citizens", () => {
    expect(alertReaderProblem({ role: "public", ...person })).toBeNull();
    expect(alertReaderProblem({ role: "admin", ...person } as Viewer)).toBe("Only citizens get these alerts.");
    expect(alertReaderProblem({ role: "guest" })).toBe("Your session has ended. Sign in again to see your alerts.");
  });
});

describe("readAlerts", () => {
  const quiet = spyOn(console, "error").mockImplementation(() => {});
  afterEach(() => quiet.mockClear());

  test("gives the list, and whose it is", async () => {
    expect(await readAlerts(ID, async () => [alert()])).toEqual({ status: "ok", userId: ID, alerts: [alert()] });
  });

  test("a failure is never shown as 'no alerts', and the log does not say whose alerts they are", async () => {
    const got = await readAlerts(ID, () => Promise.reject(new Error("down")));
    expect(got).toEqual({ status: "failed", userId: ID });
    expect(quiet.mock.calls.flat().join(" ")).toBe("[alerts] could not read the alerts of a citizen");
  });
});
