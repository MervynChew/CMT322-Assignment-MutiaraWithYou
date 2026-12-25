import { describe, expect, test } from "bun:test";
import { authLogLine, passwordChangeError } from "@/lib/auth/messages";
import { passwordChangeSchema } from "@/lib/validation/auth";

const CURRENT = "Old-pass1";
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

  test("the new password must be different from the current one", () => {
    expect(firstIssue({ currentPassword: STRONG, newPassword: STRONG })).toEqual({
      field: "newPassword",
      message: "Choose a new password that is different from your current one.",
    });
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
