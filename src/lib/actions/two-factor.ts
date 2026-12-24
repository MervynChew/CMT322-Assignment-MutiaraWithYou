"use server";

import { qrCodeImage } from "@/lib/auth/admin-access";
import { authLogLine, twoFactorErrorMessage } from "@/lib/auth/messages";
import { getCheckedLogin } from "@/lib/data/viewer";
import { createClient } from "@/lib/supabase/server";
import { totpCodeSchema, totpSetupSchema } from "@/lib/validation/two-factor";

/**
 * Server Actions for admin two-step sign-in (2FA) with an authenticator app.
 * Each one first checks, on the server, that a signed-in admin is calling it (asking Supabase
 * Auth itself), because anyone can call a Server Action without our buttons.
 * When a code is right, Supabase raises this session to "aal2" and our server saves the new
 * HttpOnly login cookies. The browser never talks to Supabase.
 */

type Failure = { ok: false; error: string };
export type TwoFactorResult = { ok: true } | Failure;
/** qrCode is null when Supabase's picture looks wrong; the secret key can still be typed into the app. */
export type SetupStart = { ok: true; factorId: string; qrCode: string | null; secret: string } | Failure;

const NOT_ADMIN: Failure = { ok: false, error: "Sign in with an administrator account first." };
const ALREADY_SET_UP: Failure = { ok: false, error: "Your authenticator app is already set up. Type its code instead." };
const NOT_SET_UP: Failure = { ok: false, error: "Set up your authenticator app first." };
const START_AGAIN: Failure = { ok: false, error: "That took too long. Start again." };

function failed(error: { code?: string; status?: number; name?: string }): Failure {
  // The team sees the code in the log; the person sees a short message (never Supabase's text).
  console.error(authLogLine("two-factor", error));
  return { ok: false, error: twoFactorErrorMessage(error) };
}

/** A signed-in admin, at either level (the code step is how they reach aal2). Null for anyone else. */
async function signedInAdmin() {
  const login = await getCheckedLogin();
  return login.viewer.role === "admin" ? login : null;
}

/** Step 1 of setup: Supabase makes a new secret key for this admin, shown as a QR code. */
export async function startTwoFactorSetup(): Promise<SetupStart> {
  const admin = await signedInAdmin();
  if (!admin) return NOT_ADMIN;
  if (admin.totp) return ALREADY_SET_UP;

  const supabase = await createClient();
  // Supabase keeps a setup that was started but never finished. Remove those first, so they
  // do not pile up and the new one can use the same name.
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) return failed(listError);
  for (const factor of factors.all) {
    if (factor.factor_type !== "totp" || factor.status !== "unverified") continue;
    const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
    if (error) return failed(error);
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "Authenticator app",
    issuer: "Mutiara with you", // the name the person sees in their app
  });
  if (error) return failed(error);
  return { ok: true, factorId: data.id, qrCode: qrCodeImage(data.totp.qr_code), secret: data.totp.secret };
}

/** Step 2 of setup: the first code from the app proves it was added correctly. */
export async function confirmTwoFactorSetup(input: unknown): Promise<TwoFactorResult> {
  const admin = await signedInAdmin();
  if (!admin) return NOT_ADMIN;
  if (admin.totp) return ALREADY_SET_UP;
  // Check everything again on the server: the form's checks can be skipped.
  const parsed = totpSetupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the code and try again." };
  const { factorId, code } = parsed.data;

  const supabase = await createClient();
  // The setup id came from the browser. Supabase only accepts the person's own, but we check too.
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) return failed(listError);
  const ownUnfinished = factors.all.some((f) => f.id === factorId && f.factor_type === "totp" && f.status === "unverified");
  if (!ownUnfinished) return START_AGAIN;

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return failed(error);
  // The app is set up and this session is now aal2. Supabase also signs this admin out everywhere else.
  return { ok: true };
}

/** Signing in: the code from the app that is already set up. */
export async function verifyTwoFactorCode(input: unknown): Promise<TwoFactorResult> {
  const admin = await signedInAdmin();
  if (!admin) return NOT_ADMIN;
  if (!admin.totp) return NOT_SET_UP;
  const parsed = totpCodeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the code and try again." };

  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: admin.totp.id, code: parsed.data.code });
  if (error) return failed(error);
  return { ok: true };
}
