import { describe, expect, test } from "bun:test";
import type { NotificationResult } from "@/lib/actions/profile";
import { createNotificationSaver, OFFLINE } from "@/lib/notification-saver";
import type { Notifications } from "@/lib/types";
import { NOTIFICATION_DEFAULTS } from "@/lib/validation/notifications";

type Key = keyof Notifications;

/** A server answer we release by hand, so a test can choose which answer comes back first. */
function later() {
  let release!: (result: NotificationResult) => void;
  let crash!: () => void;
  const promise = new Promise<NotificationResult>((resolve, reject) => {
    release = resolve;
    crash = () => reject(new Error("network down"));
  });
  return { promise, release, crash };
}

const saved = (change: Partial<Notifications>): NotificationResult => ({ ok: true, notifications: { ...NOTIFICATION_DEFAULTS, ...change } });

/** A saver with fake parts: it records what the screen showed and every error message. */
function setup(answers: Promise<NotificationResult>[]) {
  const shown: [Key, boolean][] = [];
  const errors: string[] = [];
  const sent: { key: Key; value: boolean }[] = [];
  const save = createNotificationSaver({
    show: (key, value) => shown.push([key, value]),
    save: (change) => {
      sent.push(change);
      const answer = answers.shift();
      if (!answer) throw new Error("the test gave no answer for this save");
      return answer;
    },
    fail: (message) => errors.push(message),
  });
  return { save, shown, errors, sent };
}

describe("createNotificationSaver", () => {
  test("the switch moves at once, before the server answers", () => {
    const answer = later();
    const { save, shown, sent } = setup([answer.promise]);
    void save("smartLocation", true);
    expect(shown).toEqual([["smartLocation", true]]);
    expect(sent).toEqual([{ key: "smartLocation", value: true }]);
  });

  test("a saved switch shows what the database now holds", async () => {
    const { save, shown, errors } = setup([Promise.resolve(saved({ smartLocation: true }))]);
    expect(await save("smartLocation", true)).toBe(true);
    expect(shown.at(-1)).toEqual(["smartLocation", true]);
    expect(errors).toEqual([]);
  });

  test("a refused save flips the switch back and says why", async () => {
    const { save, shown, errors } = setup([Promise.resolve({ ok: false, error: "Your account has no email address." })]);
    expect(await save("smartLocation", true)).toBe(false);
    expect(shown).toEqual([
      ["smartLocation", true],
      ["smartLocation", false],
    ]);
    expect(errors).toEqual(["Your account has no email address."]);
  });

  test("no connection flips the switch back with a friendly message", async () => {
    const answer = later();
    const { save, shown, errors } = setup([answer.promise]);
    const done = save("email", false);
    answer.crash();
    expect(await done).toBe(false);
    expect(shown).toEqual([
      ["email", false],
      ["email", true],
    ]);
    expect(errors).toEqual([OFFLINE]);
  });

  test("two quick taps: the last tap wins, even when the first answer comes back last", async () => {
    const first = later();
    const second = later();
    const { save, shown, errors } = setup([first.promise, second.promise]);
    const tapOn = save("smartLocation", true);
    const tapOff = save("smartLocation", false);
    second.release(saved({ smartLocation: false }));
    expect(await tapOff).toBe(true);
    first.release(saved({ smartLocation: true }));
    // The older answer is ignored, so the switch stays where the person left it.
    expect(await tapOn).toBe(false);
    expect(shown.at(-1)).toEqual(["smartLocation", false]);
    expect(errors).toEqual([]);
  });

  test("two quick taps answered in order: the switch does not jump back in between", async () => {
    const first = later();
    const second = later();
    const { save, shown } = setup([first.promise, second.promise]);
    const tapOn = save("smartLocation", true);
    const tapOff = save("smartLocation", false);
    first.release(saved({ smartLocation: true }));
    await tapOn;
    expect(shown.at(-1)).toEqual(["smartLocation", false]);
    second.release(saved({ smartLocation: false }));
    await tapOff;
    expect(shown.at(-1)).toEqual(["smartLocation", false]);
  });

  test("an older tap that failed shows no error once a newer tap is in charge", async () => {
    const first = later();
    const second = later();
    const { save, errors } = setup([first.promise, second.promise]);
    const tapOn = save("smartLocation", true);
    const tapOff = save("smartLocation", false);
    first.release({ ok: false, error: "We couldn't save that setting. Try again." });
    second.release(saved({ smartLocation: false }));
    await Promise.all([tapOn, tapOff]);
    expect(errors).toEqual([]);
  });

  test("a tap on one switch never changes another switch", async () => {
    const email = later();
    const smart = later();
    const { save, shown } = setup([email.promise, smart.promise]);
    const tapEmail = save("email", false);
    const tapSmart = save("smartLocation", true);
    // The email answer still holds the old smart location value; only email may be updated from it.
    email.release(saved({ email: false, smartLocation: false }));
    smart.release(saved({ email: false, smartLocation: true }));
    expect(await Promise.all([tapEmail, tapSmart])).toEqual([true, true]);
    expect(shown.filter(([key]) => key === "smartLocation")).toEqual([
      ["smartLocation", true],
      ["smartLocation", true],
    ]);
  });
});
