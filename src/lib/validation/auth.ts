import { z } from "zod";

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

export const PHONE_PATTERN = /^\+?6?0[\d\s-]{8,13}$/;

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address.").max(254));

const phone = z
  .string()
  .trim()
  .max(20, "Enter a Malaysian number, e.g. +60 12-345 6789.")
  .optional()
  .transform((p) => p || undefined)
  .refine((p) => p === undefined || PHONE_PATTERN.test(p), "Enter a Malaysian number, e.g. +60 12-345 6789.");

const newPassword = z
  .string()
  .refine((p) => new TextEncoder().encode(p).length <= PASSWORD_MAX_BYTES, "Use at most 72 characters.")
  .refine(passwordValid, "Your password doesn't meet every rule yet.");

/** z.object drops any field it does not list, so a "role" sent with the sign-up never gets through. */
export const signUpSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name.").max(100, "Use at most 100 characters."),
  email,
  phone,
  password: newPassword,
});

export const signInSchema = z.object({
  email,
  // No strength rules here: Supabase checks the password, and older passwords must still work.
  password: z.string().min(1, "Enter your password.").max(200),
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
