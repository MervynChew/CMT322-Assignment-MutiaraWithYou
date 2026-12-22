"use server";

import { cookies } from "next/headers";
import type { z } from "zod";
import { IDLE_COOKIE, idleCookieOptions, idleLimitMs, idleSecret, stampActivity } from "@/lib/auth/idle";
import { authErrorField, authErrorMessage, authLogLine } from "@/lib/auth/messages";
import { toViewer } from "@/lib/auth/viewer";
import { expiredCookieOptions } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { signInSchema, signUpSchema } from "@/lib/validation/auth";

/**
 * Server Actions for signing up, in and out. They run only on our server.
 * Next.js checks that each call comes from our own site (an origin check), which stops
 * other websites from calling them (CSRF).
 */

/** Which form box an error belongs under. No field means the whole form. */
export type AuthField = "name" | "email" | "phone" | "password";

type Failure = { ok: false; error: string; field?: AuthField };
type SignedIn = { ok: true; role: "public" | "admin"; name: string };

export type SignInResult = SignedIn | Failure;
/** checkEmail: the account was made, but "Confirm email" is on in Supabase, so there is no login yet. */
export type SignUpResult = SignedIn | { ok: true; checkEmail: true } | Failure;

const FIELDS: readonly string[] = ["name", "email", "phone", "password"];

/** The first problem Zod found, and the form box it belongs to. */
function firstProblem(error: z.ZodError): Failure {
  const issue = error.issues[0];
  const field = String(issue?.path[0] ?? "");
  return {
    ok: false,
    error: issue?.message ?? "Check the form and try again.",
    field: FIELDS.includes(field) ? (field as AuthField) : undefined,
  };
}

/** Logs what went wrong for the team (in the terminal or on Vercel), without the email or password. */
function logAuthError(action: "sign-in" | "sign-up" | "sign-out", error: { code?: string; status?: number; name?: string }) {
  // One plain string: the dev log file showed an object here as "{}", which hid the real error.
  console.error(authLogLine(action, error));
}

/** The idle-timer secret, or null (and a clear line in the terminal) when .env.local does not have it. */
function readIdleSecret(): string | null {
  try {
    return idleSecret();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return null;
  }
}

const NOT_SET_UP: Failure = { ok: false, error: "Signing in is not set up on this server yet. Please tell the Mutiara team." };

/** Starts the 30-minute idle timer (src/lib/auth/idle.ts). Without it, the very next page would sign the person out. */
async function startIdleTimer(userId: string, secret: string) {
  const limitMs = idleLimitMs();
  (await cookies()).set(IDLE_COOKIE, stampActivity(userId, Date.now(), secret), idleCookieOptions(limitMs));
}

export async function signUp(input: unknown): Promise<SignUpResult> {
  // Check everything again on the server: the form's checks can be skipped.
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return firstProblem(parsed.error);
  const { name, email, phone, password } = parsed.data;
  // Check the secret first, so a server without it never leaves someone half signed in.
  const secret = readIdleSecret();
  if (!secret) return NOT_SET_UP;

  const supabase = await createClient();
  // Supabase hashes the password; we never store or log it. The database trigger
  // then creates the profile with the role "public" (the role is never taken from here).
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: name, phone } },
  });
  if (error) {
    logAuthError("sign-up", error);
    return { ok: false, error: authErrorMessage("sign-up", error), field: authErrorField(error) };
  }

  // No session means "Confirm email" is on in Supabase: no login until the person clicks the link.
  // We turn it off for now (Task 4 turns it back on), but the form still handles this case.
  if (!data.session) return { ok: true, checkEmail: true };

  // The login cookies are now set (HttpOnly, Secure, SameSite=Lax).
  await startIdleTimer(data.session.user.id, secret);
  return { ok: true, role: "public", name };
}

export async function signIn(input: unknown): Promise<SignInResult> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return firstProblem(parsed.error);
  const secret = readIdleSecret();
  if (!secret) return NOT_SET_UP;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    logAuthError("sign-in", error);
    return { ok: false, error: authErrorMessage("sign-in", error) };
  }

  // The role comes from the profiles table, which users cannot edit.
  const { data: row } = await supabase
    .from("profiles")
    .select("full_name, phone, role")
    .eq("id", data.user.id)
    .maybeSingle();
  const viewer = toViewer({ sub: data.user.id, email: data.user.email }, row);
  if (viewer.role === "guest") {
    // Signed in, but the profile could not be read: undo the login rather than guess a role.
    await supabase.auth.signOut({ scope: "local" });
    return { ok: false, error: "We couldn't load your account. Try again in a minute." };
  }

  await startIdleTimer(data.user.id, secret);
  return { ok: true, role: viewer.role, name: viewer.name };
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  // "local": this device's login cookies are removed first (this works even offline),
  // then Supabase cancels this session's refresh token, so a copied cookie stops working too.
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) logAuthError("sign-out", error);
  // Stop the idle timer as well: nobody is signed in on this device now.
  (await cookies()).set(IDLE_COOKIE, "", expiredCookieOptions());
}
