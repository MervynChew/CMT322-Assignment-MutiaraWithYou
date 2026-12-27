import { describe, expect, test } from "bun:test";
import { createSwitchSaver, OFFLINE, type SwitchResult } from "@/lib/switch-saver";

/** A server answer we release by hand, so a test can choose which answer comes back first. */
function later() {
  let release!: (result: SwitchResult) => void;
  let crash!: () => void;
  const promise = new Promise<SwitchResult>((resolve, reject) => {
    release = resolve;
    crash = () => reject(new Error("network down"));
  });
  return { promise, release, crash };
}

/** A saver with fake parts: it records what the screen showed and every error message. */
function setup(answers: Promise<SwitchResult>[]) {
  const shown: [string, boolean][] = [];
  const errors: string[] = [];
  const save = createSwitchSaver<string>({
    show: (key, value) => shown.push([key, value]),
    save: () => answers.shift()!,
    fail: (message) => errors.push(message),
  });
  return { save, shown, errors };
}

describe("createSwitchSaver, with areas as the switches", () => {
  test("the switch moves at once and keeps what the database now holds", async () => {
    const answer = later();
    const { save, shown, errors } = setup([answer.promise]);
    const done = save("jelutong", true);
    expect(shown).toEqual([["jelutong", true]]);
    answer.release({ ok: true, value: true });
    expect(await done).toBe(true);
    expect(shown.at(-1)).toEqual(["jelutong", true]);
    expect(errors).toEqual([]);
  });

  test("a refused save flips only that area back and says why", async () => {
    const { save, shown, errors } = setup([Promise.resolve({ ok: false, error: "Not saved." })]);
    expect(await save("jelutong", true)).toBe(false);
    expect(shown).toEqual([["jelutong", true], ["jelutong", false]]);
    expect(errors).toEqual(["Not saved."]);
  });

  test("no connection flips it back with a friendly message", async () => {
    const answer = later();
    const { save, shown, errors } = setup([answer.promise]);
    const done = save("gelugor", false);
    answer.crash();
    expect(await done).toBe(false);
    expect(shown.at(-1)).toEqual(["gelugor", true]);
    expect(errors).toEqual([OFFLINE]);
  });

  test("two quick taps on one area: the last tap wins", async () => {
    const first = later();
    const second = later();
    const { save, shown } = setup([first.promise, second.promise]);
    const on = save("jelutong", true);
    const off = save("jelutong", false);
    second.release({ ok: true, value: false });
    await off;
    first.release({ ok: true, value: true });
    expect(await on).toBe(false);
    expect(shown.at(-1)).toEqual(["jelutong", false]);
  });

  test("quick taps on two areas do not disturb each other", async () => {
    const jelutong = later();
    const gelugor = later();
    const { save, shown, errors } = setup([jelutong.promise, gelugor.promise]);
    const one = save("jelutong", true);
    const two = save("gelugor", true);
    gelugor.release({ ok: true, value: true });
    jelutong.release({ ok: false, error: "Not saved." });
    expect(await Promise.all([one, two])).toEqual([false, true]);
    expect(shown.filter(([key]) => key === "gelugor").at(-1)).toEqual(["gelugor", true]);
    expect(errors).toEqual(["Not saved."]);
  });
});
