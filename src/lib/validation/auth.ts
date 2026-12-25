import { z } from "zod";
import { toMalaysianMobile } from "@/lib/phone";
import { hasRudeWord } from "./rude-words";

/**
 * Rules for sign-up and sign-in. The forms use them to help people as they type, and the
 * Server Actions check them again, because anyone can send a request without our form.
 */

export const PASSWORD_RULES: { id: string; label: string; test: (p: string) => boolean }[] = [
  { id: "length", label: "At least 8 characters", test: (p) => p.length >= 8 },
  { id: "upper", label: "One uppercase letter (A–Z)", test: (p) => /[A-Z]/.test(p) },
  { id: "lower", label: "One lowercase letter (a–z)", test: (p) => /[a-z]/.test(p) },
  { id: "number", label: "One number (0–9)", test: (p) => /\d/.test(p) },
  { id: "symbol", label: "One symbol (e.g. ! @ # $)", test: (p) => /[^A-Za-z0-9\s]/.test(p) },
];

export const passwordScore = (p: string) => PASSWORD_RULES.filter((r) => r.test(p)).length;
export const passwordValid = (p: string) => passwordScore(p) === PASSWORD_RULES.length;

/** Supabase stores passwords with bcrypt, which reads only the first 72 bytes, so longer ones are refused. */
export const PASSWORD_MAX_BYTES = 72;

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address.").max(254));

// Letters from any language (Malay, Chinese, Tamil, ...) with their accent marks, spaces, and the
// marks Malaysian names use: "A. Rahman", "Mary D'Cruz", "Muthu a/l Ramasamy", "Ahmad @ Mat".
// It must start with a letter, so a name always has at least one.
const NAME_CHARACTERS = /^[\p{L}\p{M}][\p{L}\p{M} .'’\-/@()]*$/u;

/** A person's full name, with extra spaces removed. Sign-up and the profile page share this rule. */
export const fullName = z
  .string()
  .transform((name) => name.trim().replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(2, "Enter your full name.")
      .max(100, "Use at most 100 characters.")
      .regex(NAME_CHARACTERS, "Use letters, spaces and . ' - / @ ( ) only.")
      .refine((name) => !hasRudeWord(name), "Please use your real name, without rude words."),
  );

const PHONE_MESSAGE = "Enter a Malaysian mobile number, e.g. 012-345 6789.";

/**
 * A Malaysian mobile number (see src/lib/phone.ts), saved in one standard form ("+60123456789"),
 * or "" for no number. Sign-up and the profile page share this rule.
 */
export const phoneOrBlank = z
  .string()
  .trim()
  .max(20, PHONE_MESSAGE)
  .transform((phone, ctx) => {
    if (phone === "") return "";
    const mobile = toMalaysianMobile(phone);
    if (mobile === null) {
      ctx.addIssue({ code: "custom", message: PHONE_MESSAGE });
      return z.NEVER;
    }
    return mobile;
  });

/** Sign-up: the phone may be left out or blank; both become undefined. */
const phone = phoneOrBlank.optional().transform((p) => p || undefined);

const newPassword = z
  .string()
  .refine((p) => new TextEncoder().encode(p).length <= PASSWORD_MAX_BYTES, "Use at most 72 characters.")
  .refine(passwordValid, "Your password doesn't meet every rule yet.");

/** z.object drops any field it does not list, so a "role" sent with the sign-up never gets through. */
export const signUpSchema = z.object({
  name: fullName,
  email,
  phone,
  password: newPassword,
});

export const signInSchema = z.object({
  email,
  // No strength rules here: Supabase checks the password, and older passwords must still work.
  password: z.string().min(1, "Enter your password.").max(200),
});

/**
 * Changing the password while signed in (the profile pages). Supabase checks the current password
 * itself, because "Require current password when updating" is on in the dashboard.
 * The "type it again" box never leaves the browser, the same as on sign-up.
 */
export const passwordChangeSchema = z
  .object({
    // No strength rules and no trimming: older passwords must still work, spaces and all.
    currentPassword: z.string().min(1, "Enter your current password.").max(200, "That password is too long."),
    newPassword,
  })
  .refine((p) => p.newPassword !== p.currentPassword, {
    message: "Choose a new password that is different from your current one.",
    path: ["newPassword"],
  });

/** Turns Zod's list of problems into one message per form box (the first problem wins). */
export function fieldErrors(error: z.ZodError): Partial<Record<string, string>> {
  const errors: Partial<Record<string, string>> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "");
    if (field && !errors[field]) errors[field] = issue.message;
  }
  return errors;
}

export type SignUpInput = z.input<typeof signUpSchema>;
export type SignInInput = z.input<typeof signInSchema>;
export type PasswordChangeInput = z.input<typeof passwordChangeSchema>;
