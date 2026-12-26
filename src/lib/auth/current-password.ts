import { type AuthErrorLike, authLogLine, passwordChangeError, type PasswordField } from "./messages";

/**
 * The two Supabase Auth calls the check needs. A real Supabase client's `auth` fits this,
 * and so does the small fake in tests/password-change.test.ts.
 */
export type PasswordCheckAuth = {
  signInWithPassword(credentials: { email: string; password: string }): Promise<{ error: AuthErrorLike | null }>;
  signOut(options: { scope: "local" }): Promise<{ error: AuthErrorLike | null }>;
};

/**
 * Checks the current password ourselves, by signing in once more with it. We do not rely only on
 * the Supabase setting "Require current password when updating", because a dashboard setting is
 * not in our code: on 26 Dec 2026 it was off, and a wrong current password was accepted.
 *
 * Give it the `auth` of a client that keeps nothing (src/lib/supabase/password-check.ts), so this
 * extra sign-in never replaces the person's own login cookie.
 *
 * Returns null when the password is right. Otherwise returns Supabase's error: "invalid_credentials"
 * for a wrong password, or another error (for example, Supabase can't be reached).
 */
export async function checkCurrentPassword(
  auth: PasswordCheckAuth,
  email: string,
  password: string,
): Promise<AuthErrorLike | null> {
  const { error } = await auth.signInWithPassword({ email, password });
  if (error) return error;

  // Right password. That sign-in made a new session we don't need: end it at once, so nobody can
  // use it later. "local" ends only this new session, never the one in the person's browser.
  const { error: signOutError } = await auth.signOut({ scope: "local" });
  if (signOutError) console.error(authLogLine("sign-out", signOutError));
  return null;
}

/** A reason to stop the change: the message, and the form box it goes under (none means the whole form). */
export type PasswordProblem = { message: string; field?: PasswordField };

/**
 * The checks after the form rules pass, in this order:
 * 1. Is the current password right? This always comes first. Comparing the new password with a
 *    wrong one would give a confusing message, and would let someone with a stolen login cookie
 *    test guesses against Supabase's own "same password" answer.
 * 2. Only then: is the new password the same as the current one? Capital letters count.
 * Returns null when the change may go ahead.
 */
export async function checkBeforePasswordChange(
  auth: PasswordCheckAuth,
  email: string,
  input: { currentPassword: string; newPassword: string },
): Promise<PasswordProblem | null> {
  const checkError = await checkCurrentPassword(auth, email, input.currentPassword);
  if (checkError) {
    console.error(authLogLine("password-check", checkError));
    return passwordChangeError(checkError);
  }
  // The same message Supabase's own "same_password" answer gets.
  if (input.newPassword === input.currentPassword) return passwordChangeError({ code: "same_password" });
  return null;
}
