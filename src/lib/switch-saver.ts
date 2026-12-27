export const OFFLINE = "We can't reach our server. Check your connection and try again.";

/** On success: the switch as the database now holds it. */
export type SwitchResult = { ok: true; value: boolean } | { ok: false; error: string };

type Parts<Key extends string> = {
  /** Shows one switch on screen (changes the store). */
  show: (key: Key, value: boolean) => void;
  /** Saves it on the server (calls a Server Action). */
  save: (key: Key, value: boolean) => Promise<SwitchResult>;
  /** Tells the person it failed (a toast). */
  fail: (message: string) => void;
};

/**
 * Saves on/off switches: the notification switches and the areas a person follows.
 * A tap moves the switch at once, then the server saves it:
 * - saved: the switch shows what the database now holds;
 * - refused or no connection: the switch flips back and a message says why;
 * - two quick taps on one switch: only the newest tap's answer counts, so the last tap wins.
 * Resolves true only when this tap was saved and is still the newest one.
 */
export function createSwitchSaver<Key extends string>({ show, save, fail }: Parts<Key>) {
  let taps = 0;
  const newest = new Map<Key, number>();

  return async function saveSwitch(key: Key, value: boolean): Promise<boolean> {
    const tap = ++taps;
    newest.set(key, tap);
    show(key, value);

    let result: SwitchResult;
    try {
      result = await save(key, value);
    } catch {
      result = { ok: false, error: OFFLINE };
    }

    // A newer tap on this switch is in charge now: its answer decides what shows.
    if (newest.get(key) !== tap) return false;
    if (!result.ok) {
      show(key, !value);
      fail(result.error);
      return false;
    }
    show(key, result.value);
    return true;
  };
}
