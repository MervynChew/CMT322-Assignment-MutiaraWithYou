import { z } from "zod";

/**
 * Settings for sending email. Only our server reads them (no NEXT_PUBLIC_ prefix).
 * They may be missing, for example on the laptop of a teammate: then the app works as always, and
 * only the emails are not sent.
 */

type Env = Record<string, string | undefined>;

const schema = z.object({
  EMAIL_USER: z.email(),
  // Google shows an app password as four groups with spaces. Gmail wants it without them.
  EMAIL_PASSWORD: z.string().transform((text) => text.replace(/\s/g, "")).pipe(z.string().min(1)),
  EMAIL_HOST: z.string().default("smtp.gmail.com"),
  EMAIL_PORT: z.coerce.number().int().min(1).max(65535).default(465),
  SUPABASE_SECRET_KEY: z.string().startsWith("sb_secret_"),
});

export type EmailSettings = { host: string; port: number; user: string; password: string; secretKey: string };

/** The settings, or the names of those that are missing or wrong. Never their values: this goes to the log. */
export function readEmailEnv(env: Env = process.env): { ok: true; settings: EmailSettings } | { ok: false; wrong: string[] } {
  // An empty line such as "EMAIL_HOST=" means "not set".
  const filled = Object.fromEntries(Object.keys(schema.shape).map((name) => [name, env[name]?.trim() || undefined]));
  const result = schema.safeParse(filled);
  if (!result.success) return { ok: false, wrong: [...new Set(result.error.issues.map((issue) => String(issue.path[0])))] };
  const { EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASSWORD, SUPABASE_SECRET_KEY } = result.data;
  return { ok: true, settings: { host: EMAIL_HOST, port: EMAIL_PORT, user: EMAIL_USER, password: EMAIL_PASSWORD, secretKey: SUPABASE_SECRET_KEY } };
}

/**
 * The address of our website, for links in emails. It comes from the settings and never from the
 * request: a visitor can write any address in a request, and it would end up in everybody's email.
 */
export function siteUrl(env: Env = process.env): string {
  const own = z.url({ protocol: /^https?$/ }).safeParse(env.SITE_URL?.trim());
  if (own.success) return own.data.replace(/\/+$/, "");
  // Vercel sets this one by itself.
  return env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000";
}
