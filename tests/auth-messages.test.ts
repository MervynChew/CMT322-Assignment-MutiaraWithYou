import { describe, expect, test } from "bun:test";
import { authErrorField, authErrorMessage, authLogLine } from "@/lib/auth/messages";

describe("authErrorField", () => {
  test.each(["user_already_exists", "email_exists", "email_address_invalid"])("%s belongs under the email box", (code) => {
    expect(authErrorField({ code })).toBe("email");
  });

  test("a weak password belongs under the password box", () => {
    expect(authErrorField({ code: "weak_password" })).toBe("password");
  });

  test("other errors belong to the whole form", () => {
    expect(authErrorField({ name: "AuthRetryableFetchError", status: 0 })).toBeUndefined();
  });
});

const WRONG = "Email or password is wrong.";
const OFFLINE = "We can't reach the login service. Try again in a minute.";
const TOO_MANY = "Too many tries. Wait a few minutes, then try again.";

describe("authErrorMessage for sign-in", () => {
  test("a wrong email or password gives one message, so nobody learns which emails have accounts", () => {
    expect(authErrorMessage("sign-in", { code: "invalid_credentials", status: 400 })).toBe(WRONG);
  });

  test("an unconfirmed email asks the person to confirm it", () => {
    expect(authErrorMessage("sign-in", { code: "email_not_confirmed", status: 400 })).toBe(
      "Confirm your email first. Check your inbox for the link.",
    );
  });

  test("too many tries asks the person to wait", () => {
    expect(authErrorMessage("sign-in", { code: "over_request_rate_limit", status: 429 })).toBe(TOO_MANY);
  });

  test("a network failure says the login service can't be reached", () => {
    expect(authErrorMessage("sign-in", { name: "AuthRetryableFetchError", status: 0 })).toBe(OFFLINE);
  });

  test("a Supabase server error also counts as unreachable", () => {
    expect(authErrorMessage("sign-in", { status: 503 })).toBe(OFFLINE);
  });

  test("email sign-in switched off in Supabase is explained", () => {
    expect(authErrorMessage("sign-in", { code: "email_provider_disabled", status: 422 })).toBe(
      "Signing in with email is turned off right now. Try again later.",
    );
  });

  test("an unknown error gives a general message", () => {
    expect(authErrorMessage("sign-in", { code: "something_new", status: 400 })).toBe("We couldn't sign you in. Try again.");
  });
});

describe("authErrorMessage for sign-up", () => {
  test.each(["user_already_exists", "email_exists"])("%s suggests signing in instead", (code) => {
    expect(authErrorMessage("sign-up", { code, status: 422 })).toBe("An account may already use this email. Try signing in.");
  });

  test("a weak password is explained", () => {
    expect(authErrorMessage("sign-up", { code: "weak_password", status: 422 })).toBe(
      "Choose a stronger password that meets every rule.",
    );
  });

  test.each(["over_request_rate_limit", "over_email_send_rate_limit"])("%s asks the person to wait", (code) => {
    expect(authErrorMessage("sign-up", { code, status: 429 })).toBe(TOO_MANY);
  });

  test.each(["signup_disabled", "email_provider_disabled"])("closed sign-ups (%s) are explained", (code) => {
    expect(authErrorMessage("sign-up", { code, status: 400 })).toBe("New accounts are turned off right now.");
  });

  test("an email address Supabase refuses is explained", () => {
    expect(authErrorMessage("sign-up", { code: "email_address_invalid", status: 400 })).toBe("Use a real email address.");
  });

  test("a network failure says the login service can't be reached", () => {
    expect(authErrorMessage("sign-up", { name: "AuthRetryableFetchError", status: 0 })).toBe(OFFLINE);
  });

  test("an unknown error gives a general message", () => {
    expect(authErrorMessage("sign-up", { code: "something_new", status: 400 })).toBe("We couldn't create your account. Try again.");
  });
});

describe("authLogLine", () => {
  test("is one plain line with the code and status, so every log viewer shows it", () => {
    expect(authLogLine("sign-in", { code: "email_provider_disabled", status: 422, name: "AuthApiError" })).toBe(
      "[auth] sign-in failed: code=email_provider_disabled status=422 name=AuthApiError",
    );
  });

  test("never includes Supabase's own text, which can contain the person's email", () => {
    const error = { code: "email_address_invalid", status: 400, name: "AuthApiError", message: 'Email address "someone@example.com" is invalid' };
    expect(authLogLine("sign-up", error)).not.toContain("someone@example.com");
  });

  test("still says something useful for a network failure with no code", () => {
    expect(authLogLine("sign-out", { name: "AuthRetryableFetchError", status: 0 })).toBe(
      "[auth] sign-out failed: code=none status=0 name=AuthRetryableFetchError",
    );
  });
});
