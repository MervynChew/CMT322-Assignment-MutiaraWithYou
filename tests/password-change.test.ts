import { describe, expect, spyOn, test } from "bun:test";
import { checkBeforePasswordChange, checkCurrentPassword } from "@/lib/auth/current-password";
import { type AuthErrorLike, authLogLine, passwordChangeError } from "@/lib/auth/messages";
import { passwordChangeSchema } from "@/lib/validation/auth";

const CURRENT = "Old-pass1";
// Made-up test values only. Never put a real email or password in a test.
const STRONG = "New-pass2!";

/** The first problem Zod finds: which box it belongs to, and its message. */
function firstIssue(input: unknown) {
  const result = passwordChangeSchema.safeParse(input);
  if (result.success) throw new Error("expected the input to be refused");
  const issue = result.error.issues[0];
  return { field: issue?.path[0], message: issue?.message };
}

describe("passwordChangeSchema", () => {
  test("a current password and a strong new one pass, unchanged", () => {
    const result = passwordChangeSchema.safeParse({ currentPassword: CURRENT, newPassword: STRONG });
    expect(result.success).toBe(true);
    expect(result.data).toEqual({ currentPassword: CURRENT, newPassword: STRONG });
  });

  test("spaces in a password are kept, never trimmed", () => {
    const result = passwordChangeSchema.safeParse({ currentPassword: " old pass ", newPassword: " New-pass2! " });
    expect(result.data).toEqual({ currentPassword: " old pass ", newPassword: " New-pass2! " });
  });

  test("the current password must be filled in", () => {
    expect(firstIssue({ currentPassword: "", newPassword: STRONG })).toEqual({
      field: "currentPassword",
      message: "Enter your current password.",
    });
  });

  test("a very long current password is refused before it reaches Supabase", () => {
    expect(firstIssue({ currentPassword: "a".repeat(201), newPassword: STRONG }).field).toBe("currentPassword");
  });

  test("the new password must meet every sign-up rule", () => {
    expect(firstIssue({ currentPassword: CURRENT, newPassword: "password" })).toEqual({
      field: "newPassword",
      message: "Your password doesn't meet every rule yet.",
    });
  });

  test("the new password may be at most 72 bytes, because Supabase's bcrypt reads no more", () => {
    expect(firstIssue({ currentPassword: CURRENT, newPassword: `Aa1!${"a".repeat(69)}` })).toEqual({
      field: "newPassword",
      message: "Use at most 72 characters.",
    });
  });

  test("the same password in both boxes passes the form rules: that check waits for the current password check", () => {
    // Comparing with the typed current password means nothing until we know it is right,
    // so checkBeforePasswordChange does it (see below), after checking the current password.
    expect(passwordChangeSchema.safeParse({ currentPassword: STRONG, newPassword: STRONG }).success).toBe(true);
  });

  test("anything that is not text is refused", () => {
    expect(passwordChangeSchema.safeParse({ currentPassword: 123, newPassword: STRONG }).success).toBe(false);
    expect(passwordChangeSchema.safeParse(null).success).toBe(false);
  });

  test("extra fields such as an email or a role are dropped", () => {
    const result = passwordChangeSchema.safeParse({ currentPassword: CURRENT, newPassword: STRONG, email: "x@y.com", role: "admin" });
    expect(result.data).toEqual({ currentPassword: CURRENT, newPassword: STRONG });
  });
});

const OFFLINE = "We can't reach the login service. Try again in a minute.";
const TOO_MANY = "Too many tries. Wait a few minutes, then try again.";

describe("passwordChangeError", () => {
  test("a wrong current password goes under the current password box", () => {
    expect(passwordChangeError({ code: "current_password_invalid", status: 400 })).toEqual({
      message: "Your current password is wrong.",
      field: "currentPassword",
    });
  });

  test("a wrong current password from our own check goes under the current password box", () => {
    // Our own check signs in again, and Supabase's sign-in calls a wrong password "invalid_credentials".
    expect(passwordChangeError({ code: "invalid_credentials", status: 400 })).toEqual({
      message: "Your current password is wrong.",
      field: "currentPassword",
    });
  });

  test("a missing current password goes under the current password box", () => {
    expect(passwordChangeError({ code: "current_password_required", status: 400 })).toEqual({
      message: "Enter your current password.",
      field: "currentPassword",
    });
  });

  test("the same password again goes under the new password box", () => {
    expect(passwordChangeError({ code: "same_password", status: 422 })).toEqual({
      message: "Choose a new password that is different from your current one.",
      field: "newPassword",
    });
  });

  test("a password Supabase finds too weak goes under the new password box", () => {
    expect(passwordChangeError({ code: "weak_password", status: 422 })).toEqual({
      message: "Choose a stronger password that meets every rule.",
      field: "newPassword",
    });
  });

  test("an admin who has not finished two-step sign-in is told to finish it", () => {
    expect(passwordChangeError({ code: "insufficient_aal", status: 401 })).toEqual({
      message: "Finish two-step sign-in first, then try again.",
    });
  });

  test.each(["reauthentication_needed", "reauth_nonce_missing", "reauthentication_not_valid"])(
    "%s (an email code is needed) says we can't send it yet",
    (code) => {
      expect(passwordChangeError({ code, status: 400 })).toEqual({
        message: "Changing your password needs an email code, which we can't send yet. Please tell the Mutiara team.",
      });
    },
  );

  test.each(["session_not_found", "session_expired"])("%s asks the person to sign in again", (code) => {
    expect(passwordChangeError({ code, status: 403 })).toEqual({
      message: "Your session has ended. Sign in again to change your password.",
    });
  });

  test("too many tries asks the person to wait", () => {
    expect(passwordChangeError({ code: "over_request_rate_limit", status: 429 })).toEqual({ message: TOO_MANY });
  });

  test("no answer from Supabase says we can't reach it", () => {
    expect(passwordChangeError({ name: "AuthRetryableFetchError", status: 0 })).toEqual({ message: OFFLINE });
    expect(passwordChangeError({ code: "unexpected_failure", status: 500 })).toEqual({ message: OFFLINE });
  });

  test("anything else gives a general message, never Supabase's own text", () => {
    expect(passwordChangeError({ code: "something_new", status: 400 })).toEqual({
      message: "We couldn't change your password. Try again.",
    });
  });
});

test("the log line names the password change and leaves out any personal text", () => {
  expect(authLogLine("password-change", { code: "current_password_invalid", status: 400, name: "AuthApiError" })).toBe(
    "[auth] password-change failed: code=current_password_invalid status=400 name=AuthApiError",
  );
});

test("the log line names our own current password check", () => {
  expect(authLogLine("password-check", { code: "invalid_credentials", status: 400, name: "AuthApiError" })).toBe(
    "[auth] password-check failed: code=invalid_credentials status=400 name=AuthApiError",
  );
});

/**
 * A pretend Supabase "auth" part. It answers with the errors we give it and remembers each call,
 * so the tests can see what checkCurrentPassword asked for. No network, no real account.
 */
function fakeAuth(signInError: AuthErrorLike | null, signOutError: AuthErrorLike | null = null) {
  const signIns: { email: string; password: string }[] = [];
  const signOuts: { scope: "local" }[] = [];
  const auth = {
    async signInWithPassword(credentials: { email: string; password: string }) {
      signIns.push(credentials);
      return { error: signInError };
    },
    async signOut(options: { scope: "local" }) {
      signOuts.push(options);
      return { error: signOutError };
    },
  };
  return { auth, signIns, signOuts };
}

/** What Supabase's sign-in says for a wrong password. */
const WRONG = { code: "invalid_credentials", status: 400, name: "AuthApiError" };
const EMAIL = "aisyah@example.com";
const TYPO = "Wrong-pass1";

describe("checkCurrentPassword: our own check, so it works even if the Supabase setting is off", () => {
  test("a wrong current password is refused, and no extra session is left to end", async () => {
    const { auth, signIns, signOuts } = fakeAuth(WRONG);
    expect(await checkCurrentPassword(auth, EMAIL, TYPO)).toEqual(WRONG);
    expect(signIns).toEqual([{ email: EMAIL, password: TYPO }]);
    expect(signOuts).toEqual([]);
  });

  test("the right current password passes, and the extra session is ended at once", async () => {
    const { auth, signIns, signOuts } = fakeAuth(null);
    expect(await checkCurrentPassword(auth, EMAIL, CURRENT)).toBeNull();
    expect(signIns).toEqual([{ email: EMAIL, password: CURRENT }]);
    // "local" ends only this extra session, never the person's real one in their browser.
    expect(signOuts).toEqual([{ scope: "local" }]);
  });

  test("the right password still passes if ending the extra session fails, and the team sees a log line", async () => {
    const logged = spyOn(console, "error").mockImplementation(() => {});
    try {
      const { auth } = fakeAuth(null, { code: "session_not_found", status: 404, name: "AuthApiError" });
      expect(await checkCurrentPassword(auth, EMAIL, CURRENT)).toBeNull();
      expect(logged).toHaveBeenCalledWith("[auth] sign-out failed: code=session_not_found status=404 name=AuthApiError");
    } finally {
      logged.mockRestore();
    }
  });

  test("no answer from Supabase is passed on, so the person sees the offline message", async () => {
    const offline = { name: "AuthRetryableFetchError", status: 0 };
    const { auth, signOuts } = fakeAuth(offline);
    const error = await checkCurrentPassword(auth, EMAIL, CURRENT);
    expect(error).toEqual(offline);
    expect(passwordChangeError(error!)).toEqual({ message: OFFLINE });
    expect(signOuts).toEqual([]);
  });
});

describe("checkBeforePasswordChange: first 'is the current password right?', only then 'is the new one the same?'", () => {
  test("a wrong current password wins, even when the new box repeats what was typed", async () => {
    const logged = spyOn(console, "error").mockImplementation(() => {});
    try {
      const { auth } = fakeAuth(WRONG);
      expect(await checkBeforePasswordChange(auth, EMAIL, { currentPassword: TYPO, newPassword: TYPO })).toEqual({
        message: "Your current password is wrong.",
        field: "currentPassword",
      });
      // The team sees why in the log, and the log never holds the password.
      expect(logged).toHaveBeenCalledWith("[auth] password-check failed: code=invalid_credentials status=400 name=AuthApiError");
    } finally {
      logged.mockRestore();
    }
  });

  test("the right current password typed again as the new one is refused as the same password", async () => {
    const { auth, signOuts } = fakeAuth(null);
    expect(await checkBeforePasswordChange(auth, EMAIL, { currentPassword: CURRENT, newPassword: CURRENT })).toEqual({
      message: "Choose a new password that is different from your current one.",
      field: "newPassword",
    });
    expect(signOuts).toEqual([{ scope: "local" }]); // the extra session is still ended
  });

  test("the right current password and a different new one: no problem, the change may go ahead", async () => {
    const { auth } = fakeAuth(null);
    expect(await checkBeforePasswordChange(auth, EMAIL, { currentPassword: CURRENT, newPassword: STRONG })).toBeNull();
  });

  test("capital letters count: a new password that differs only in capitals is a different password", async () => {
    const { auth } = fakeAuth(null);
    const capitals = CURRENT.toUpperCase();
    expect(await checkBeforePasswordChange(auth, EMAIL, { currentPassword: CURRENT, newPassword: capitals })).toBeNull();
  });

  test("no answer from Supabase gives the offline message, never 'wrong password'", async () => {
    const logged = spyOn(console, "error").mockImplementation(() => {});
    try {
      const { auth } = fakeAuth({ name: "AuthRetryableFetchError", status: 0 });
      expect(await checkBeforePasswordChange(auth, EMAIL, { currentPassword: CURRENT, newPassword: STRONG })).toEqual({
        message: OFFLINE,
      });
    } finally {
      logged.mockRestore();
    }
  });
});
