import { describe, expect, test } from "bun:test";
import {
  hasFreshStamp,
  IDLE_COOKIE,
  idleCookieOptions,
  idleLimitMs,
  idleSecret,
  isStillActive,
  requestKind,
  stampActivity,
} from "@/lib/auth/idle";

// A made-up secret for the tests only. The real one lives in .env.local.
const SECRET = "test-secret-that-is-long-enough-0123456789";
const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const MINUTE = 60_000;
const LIMIT = 30 * MINUTE;
const NOW = Date.UTC(2026, 11, 22, 9, 0, 0);

describe("isStillActive: the 30-minute rule", () => {
  const stamp = stampActivity(USER_A, NOW, SECRET);

  test("29 minutes 59 seconds after the last request: still signed in", () => {
    expect(isStillActive(stamp, USER_A, NOW + LIMIT - 1000, SECRET, LIMIT)).toBe(true);
  });

  test("exactly 30 minutes after the last request: signed out", () => {
    expect(isStillActive(stamp, USER_A, NOW + LIMIT, SECRET, LIMIT)).toBe(false);
  });

  test("someone changed the time in the cookie: signed out", () => {
    const signature = stamp.split(".")[1];
    const forged = `${NOW + 20 * MINUTE}.${signature}`;
    expect(isStillActive(forged, USER_A, NOW + 31 * MINUTE, SECRET, LIMIT)).toBe(false);
  });

  test("a fresh stamp from account B does not keep account A signed in", () => {
    const fromB = stampActivity(USER_B, NOW, SECRET);
    expect(isStillActive(fromB, USER_A, NOW + MINUTE, SECRET, LIMIT)).toBe(false);
  });

  test("a stamp made with another secret: signed out", () => {
    const other = stampActivity(USER_A, NOW, "another-secret-that-is-also-long-0123456");
    expect(isStillActive(other, USER_A, NOW + MINUTE, SECRET, LIMIT)).toBe(false);
  });

  test("no cookie, or a broken one: signed out", () => {
    for (const bad of [undefined, "", "abc", "123", "123.", `.${stamp.split(".")[1]}`, `12a.${stamp.split(".")[1]}`]) {
      expect(isStillActive(bad, USER_A, NOW + MINUTE, SECRET, LIMIT)).toBe(false);
    }
  });

  test("the cookie holds the time and a signature, never the user id", () => {
    expect(stamp).toMatch(/^\d+\.[A-Za-z0-9_-]+$/);
    expect(stamp).not.toContain(USER_A);
  });
});

describe("idleSecret: the secret comes from the environment", () => {
  test("reads SESSION_IDLE_SECRET", () => {
    expect(idleSecret({ SESSION_IDLE_SECRET: SECRET })).toBe(SECRET);
  });

  test("a stamp made with the secret from the environment checks out", () => {
    const secret = idleSecret({ SESSION_IDLE_SECRET: SECRET });
    expect(isStillActive(stampActivity(USER_A, NOW, secret), USER_A, NOW + MINUTE, SECRET, LIMIT)).toBe(true);
  });

  test("missing: a clear error that names the setting", () => {
    expect(() => idleSecret({})).toThrow("SESSION_IDLE_SECRET");
  });

  test("too short to be safe: the same clear error", () => {
    expect(() => idleSecret({ SESSION_IDLE_SECRET: "short" })).toThrow("SESSION_IDLE_SECRET");
  });
});

describe("idleLimitMs: how long a person may rest", () => {
  test("30 minutes when nothing is set", () => {
    expect(idleLimitMs({})).toBe(LIMIT);
  });

  test("SESSION_IDLE_MINUTES=1 for a quick demo", () => {
    expect(idleLimitMs({ SESSION_IDLE_MINUTES: "1" })).toBe(MINUTE);
  });

  test("a value that is not a sensible whole number falls back to 30", () => {
    for (const bad of ["abc", "0", "-5", "1.5", "", "99999"]) {
      expect(idleLimitMs({ SESSION_IDLE_MINUTES: bad })).toBe(LIMIT);
    }
  });
});

describe("requestKind: a page visit or an action", () => {
  // Inside proxy.ts, Next.js removes its own router headers (rsc, next-router-prefetch, ...),
  // so the proxy cannot tell a link loaded early in the background from a real visit.
  // Only the method is used, and every GET counts as a page visit.
  test("GET and HEAD are page visits (a visit, a link click or a background load)", () => {
    expect(requestKind("GET")).toBe("page");
    expect(requestKind("HEAD")).toBe("page");
  });

  test("a Server Action or any form POST is an action", () => {
    expect(requestKind("POST")).toBe("action");
  });

  test("other methods that change data are actions too", () => {
    expect(requestKind("PUT")).toBe("action");
    expect(requestKind("DELETE")).toBe("action");
  });
});

describe("idleCookieOptions", () => {
  test("HttpOnly, SameSite=Lax, whole site, gone from the browser after the limit", () => {
    expect(idleCookieOptions(LIMIT, "production")).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 1800,
    });
  });

  test("not Secure on http://localhost in development", () => {
    expect(idleCookieOptions(LIMIT, "development").secure).toBe(false);
  });

  test("the cookie name", () => {
    expect(IDLE_COOKIE).toBe("mwy_last_active");
  });
});

describe("hasFreshStamp: the second check, where page data is read", () => {
  // The proxy skips some addresses (for example /x.png), so the code that reads the
  // signed-in person's data checks the stamp again, with the key and limit from the environment.
  const env = { SESSION_IDLE_SECRET: SECRET };
  const stamp = stampActivity(USER_A, NOW, SECRET);

  test("a fresh stamp for this user: still signed in", () => {
    expect(hasFreshStamp(stamp, USER_A, NOW + MINUTE, env)).toBe(true);
  });

  test("past the limit: signed out", () => {
    expect(hasFreshStamp(stamp, USER_A, NOW + LIMIT, env)).toBe(false);
  });

  test("reads the limit from SESSION_IDLE_MINUTES", () => {
    const oneMinute = { ...env, SESSION_IDLE_MINUTES: "1" };
    expect(hasFreshStamp(stamp, USER_A, NOW + 2 * MINUTE, oneMinute)).toBe(false);
  });

  test("no cookie: signed out", () => {
    expect(hasFreshStamp(undefined, USER_A, NOW, env)).toBe(false);
  });

  test("another user's stamp: signed out", () => {
    expect(hasFreshStamp(stamp, USER_B, NOW + MINUTE, env)).toBe(false);
  });

  test("no secret on the server: signed out, and no crash (fail closed)", () => {
    expect(hasFreshStamp(stamp, USER_A, NOW + MINUTE, {})).toBe(false);
  });
});
