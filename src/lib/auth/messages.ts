/** The parts of a Supabase Auth error we look at. */
export type AuthErrorLike = { code?: string; name?: string; status?: number };

const OFFLINE = "We can't reach the login service. Try again in a minute.";
const TOO_MANY = "Too many tries. Wait a few minutes, then try again.";

/** No answer at all, or Supabase itself failed. */
function unreachable(error: AuthErrorLike) {
  return error.name === "AuthRetryableFetchError" || error.status === 0 || (error.status ?? 0) >= 500;
}

/**
 * One plain line for the server log (the terminal, or Vercel's logs), so the team can see why
 * a login failed. It leaves out Supabase's own text, which can contain the person's email.
 */
export function authLogLine(
  action: "sign-in" | "sign-up" | "sign-out" | "two-factor" | "password-change" | "password-check",
  error: AuthErrorLike,
): string {
  return `[auth] ${action} failed: code=${error.code ?? "none"} status=${error.status ?? "none"} name=${error.name ?? "none"}`;
}

/** Which form box the message belongs under. Undefined means the whole form. */
export function authErrorField(error: AuthErrorLike): "email" | "password" | undefined {
  switch (error.code) {
    case "user_already_exists":
    case "email_exists":
    case "email_address_invalid":
      return "email";
    case "weak_password":
      return "password";
    default:
      return undefined;
  }
}

/**
 * Turns a Supabase Auth error into a short message for people.
 * It never shows Supabase's own text, and a failed sign-in never says whether the email exists.
 */
export function authErrorMessage(action: "sign-in" | "sign-up", error: AuthErrorLike): string {
  if (unreachable(error)) return OFFLINE;
  if (error.code === "over_request_rate_limit" || error.code === "over_email_send_rate_limit") return TOO_MANY;

  if (action === "sign-in") {
    switch (error.code) {
      case "invalid_credentials":
        return "Email or password is wrong.";
      case "email_not_confirmed":
        return "Confirm your email first. Check your inbox for the link.";
      case "email_provider_disabled": // the Email provider is switched off in the Supabase dashboard
        return "Signing in with email is turned off right now. Try again later.";
      default:
        return "We couldn't sign you in. Try again.";
    }
  }

  switch (error.code) {
    case "user_already_exists":
    case "email_exists":
      return "An account may already use this email. Try signing in.";
    case "weak_password":
      return "Choose a stronger password that meets every rule.";
    case "signup_disabled":
    case "email_provider_disabled":
      return "New accounts are turned off right now.";
    case "email_address_invalid":
      return "Use a real email address.";
    default:
      return "We couldn't create your account. Try again.";
  }
}

/** The boxes of the change-password form. The "type it again" box is checked only in the browser. */
export type PasswordField = "currentPassword" | "newPassword";

/**
 * Turns a Supabase error from changing the password into a short message, and the form box it
 * belongs under (none means the whole form). The codes come from Supabase Auth's PUT /user.
 */
export function passwordChangeError(error: AuthErrorLike): { message: string; field?: PasswordField } {
  if (unreachable(error)) return { message: OFFLINE };
  switch (error.code) {
    case "over_request_rate_limit":
      return { message: TOO_MANY };
    case "current_password_invalid": // Supabase's own check (the dashboard setting)
    case "invalid_credentials": // our own check, which signs in again (src/lib/auth/current-password.ts)
      return { message: "Your current password is wrong.", field: "currentPassword" };
    case "current_password_required":
      return { message: "Enter your current password.", field: "currentPassword" };
    case "same_password":
      return { message: "Choose a new password that is different from your current one.", field: "newPassword" };
    case "weak_password":
      return { message: "Choose a stronger password that meets every rule.", field: "newPassword" };
    case "insufficient_aal": // an admin whose login has not passed the 6-digit code step
      return { message: "Finish two-step sign-in first, then try again." };
    case "reauthentication_needed":
    case "reauth_nonce_missing":
    case "reauthentication_not_valid":
      // "Secure password change" is on in the Supabase dashboard. It emails a code, and our email
      // sending is not set up yet, so that setting must stay off for now.
      return { message: "Changing your password needs an email code, which we can't send yet. Please tell the Mutiara team." };
    case "session_not_found":
    case "session_expired":
      return { message: "Your session has ended. Sign in again to change your password." };
    default:
      return { message: "We couldn't change your password. Try again." };
  }
}

/** Turns a Supabase error from the 6-digit code step (setup or sign-in) into a short message. */
export function twoFactorErrorMessage(error: AuthErrorLike): string {
  if (unreachable(error)) return OFFLINE;
  switch (error.code) {
    case "over_request_rate_limit":
      return TOO_MANY;
    case "mfa_verification_failed":
      return "That code is not right. Type the code your app shows now.";
    case "mfa_challenge_expired":
    case "mfa_factor_not_found":
      return "That took too long. Start again.";
    case "mfa_totp_enroll_not_enabled":
    case "mfa_totp_verify_not_enabled":
      return "Two-step sign-in is turned off on this server. Please tell the Mutiara team.";
    default:
      return "We couldn't check your code. Try again.";
  }
}
