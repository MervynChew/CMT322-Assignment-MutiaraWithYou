import { z } from "zod";
import { fullName, phoneOrBlank } from "./auth";

/**
 * Changes a signed-in person makes to their own profile. Only the fields that are sent change.
 * The email is not here: it lives in Supabase Auth, and changing it needs a confirmation email
 * (planned for later). z.object drops every field it does not list, so "role", "email" or an
 * "id" sent here never get through.
 */
export const profileUpdateSchema = z
  .object({
    name: fullName.optional(),
    // A blank phone removes the number; the database stores "no number" as null.
    phone: phoneOrBlank.transform((p) => p || null).optional(),
  })
  .refine((change) => change.name !== undefined || change.phone !== undefined, "There is nothing to save.");

export type ProfileUpdateInput = z.input<typeof profileUpdateSchema>;
export type ProfileUpdate = z.output<typeof profileUpdateSchema>;

type ProfileRow = { full_name?: string; phone?: string | null; notify_whatsapp?: false; notify_sms?: false };

/**
 * The `profiles` columns to change. A field that was not sent is left out, so it stays as it is.
 * Removing the phone also turns WhatsApp off in the same save: it needs a number. The old SMS switch
 * is not on screen any more, but a database rule still refuses "SMS on, no phone", so it goes off too.
 */
export function toProfileRow(change: ProfileUpdate): ProfileRow {
  const row: ProfileRow = {};
  if (change.name !== undefined) row.full_name = change.name;
  if (change.phone !== undefined) row.phone = change.phone;
  if (change.phone === null) {
    row.notify_whatsapp = false;
    row.notify_sms = false;
  }
  return row;
}
