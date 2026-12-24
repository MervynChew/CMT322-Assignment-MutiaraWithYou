import { z } from "zod";

const CODE_MESSAGE = "Type the 6-digit code from your authenticator app.";

/** The 6-digit code. Spaces are removed first, because some apps show it as "123 456". */
const code = z
  .string(CODE_MESSAGE)
  .transform((value) => value.replace(/\s/g, ""))
  .pipe(z.string().regex(/^[0-9]{6}$/, CODE_MESSAGE));

/** Typing the code when signing in. */
export const totpCodeSchema = z.object({ code });

/** Finishing the setup: the id Supabase gave the new authenticator app, and the first code from it. */
export const totpSetupSchema = z.object({
  factorId: z.uuid("This setup has expired. Start again."),
  code,
});
