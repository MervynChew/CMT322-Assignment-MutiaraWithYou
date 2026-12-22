import { describe, expect, test } from "bun:test";
import { authCookieOptions, hasAuthCookie, readSupabaseEnv, withTimeout } from "@/lib/supabase/config";

describe("withTimeout", () => {
  // A fake request that never answers until it is told to stop.
  const hanging = ((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    })) as typeof fetch;

  test("a call to Supabase that takes too long is stopped", async () => {
    await expect(withTimeout(hanging, 20)("https://example.supabase.co")).rejects.toThrow();
  });

  test("a quick call goes through untouched", async () => {
    const quick = (async () => new Response("ok")) as unknown as typeof fetch;
    const response = await withTimeout(quick, 1000)("https://example.supabase.co");
    expect(await response.text()).toBe("ok");
  });
});

describe("hasAuthCookie", () => {
  test("a guest with no cookies has no login cookie", () => {
    expect(hasAuthCookie([])).toBe(false);
  });

  test("other cookies are not login cookies", () => {
    expect(hasAuthCookie([{ name: "theme" }, { name: "sb-note" }])).toBe(false);
  });

  test("Supabase's login cookie is found, also when it is split into parts", () => {
    expect(hasAuthCookie([{ name: "sb-dmtarbyslzfewimmvtwf-auth-token" }])).toBe(true);
    expect(hasAuthCookie([{ name: "theme" }, { name: "sb-dmtarbyslzfewimmvtwf-auth-token.1" }])).toBe(true);
  });
});

describe("authCookieOptions", () => {
  test("browser JavaScript cannot read the login cookie (HttpOnly)", () => {
    expect(authCookieOptions("production").httpOnly).toBe(true);
  });

  test("in production the login cookie is only sent over HTTPS (Secure)", () => {
    expect(authCookieOptions("production").secure).toBe(true);
  });

  test("the login cookie uses SameSite=Lax and covers the whole site", () => {
    const options = authCookieOptions("production");
    expect(options.sameSite).toBe("lax");
    expect(options.path).toBe("/");
  });

  test("Secure is off only in development, because http://localhost has no HTTPS", () => {
    expect(authCookieOptions("development").secure).toBe(false);
    expect(authCookieOptions("development").httpOnly).toBe(true);
  });

  test("an unknown environment keeps Secure on (the safe default)", () => {
    expect(authCookieOptions(undefined).secure).toBe(true);
    expect(authCookieOptions("test").secure).toBe(true);
  });
});

describe("readSupabaseEnv", () => {
  const good = {
    SUPABASE_URL: "https://abcdefgh.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_example123",
  };

  test("gives back the URL and the publishable key", () => {
    expect(readSupabaseEnv(good)).toEqual({
      url: "https://abcdefgh.supabase.co",
      publishableKey: "sb_publishable_example123",
    });
  });

  test("a missing URL fails with an error that names SUPABASE_URL", () => {
    expect(() => readSupabaseEnv({ SUPABASE_PUBLISHABLE_KEY: good.SUPABASE_PUBLISHABLE_KEY })).toThrow(/SUPABASE_URL/);
  });

  test("a URL that is not a web address fails", () => {
    expect(() => readSupabaseEnv({ ...good, SUPABASE_URL: "abcdefgh.supabase" })).toThrow(/SUPABASE_URL/);
  });

  test("a missing key fails with an error that names SUPABASE_PUBLISHABLE_KEY", () => {
    expect(() => readSupabaseEnv({ SUPABASE_URL: good.SUPABASE_URL })).toThrow(/SUPABASE_PUBLISHABLE_KEY/);
  });

  test("a secret key pasted by mistake is refused, because it would skip Row Level Security", () => {
    expect(() => readSupabaseEnv({ ...good, SUPABASE_PUBLISHABLE_KEY: "sb_secret_abc123" })).toThrow(/SUPABASE_PUBLISHABLE_KEY/);
  });
});
