"use server";

import { profileEditor } from "@/lib/auth/admin-access";
import { getAdminCheck } from "@/lib/data/admin";
import { createClient } from "@/lib/supabase/server";
import { profileUpdateSchema, toProfileRow } from "@/lib/validation/profile";

/**
 * Saves changes to the signed-in person's own profile (name and phone), for citizens and admins.
 * Next.js checks that each call comes from our own site. We still check everything again here,
 * because anyone can call a Server Action without our form.
 */

export type ProfileField = "name" | "phone";
type Failure = { ok: false; error: string; field?: ProfileField };
/** On success: the saved values, as the database now holds them. */
export type ProfileResult = { ok: true; name: string; phone: string } | Failure;

const NOT_SAVED: Failure = { ok: false, error: "We couldn't save your profile. Try again." };

export async function updateProfile(input: unknown): Promise<ProfileResult> {
  // 1. Who is asking? This asks Supabase Auth itself (getUser), so a login cookie copied before
  //    sign-out fails. It also ends the session after 30 minutes without activity.
  const { viewer, access } = await getAdminCheck();
  const editor = profileEditor(viewer, access);
  if ("error" in editor) return { ok: false, error: editor.error };

  // 2. Check the input on the server, even though the form checked it already.
  const parsed = profileUpdateSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path[0];
    return {
      ok: false,
      error: issue?.message ?? "Check the form and try again.",
      field: field === "name" || field === "phone" ? field : undefined,
    };
  }

  // 3. Save. The row is the signed-in person's own id, never one from the browser. In the database,
  //    Row Level Security also allows a person to change only their own row, and only these two columns.
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .update(toProfileRow(parsed.data))
    .eq("id", editor.id)
    .select("full_name, phone")
    .maybeSingle<{ full_name: string; phone: string | null }>();
  if (error) {
    // The team sees the database's error code in the log; never the name or phone.
    console.error(`[profile] update failed: code=${error.code ?? "none"}`);
    return NOT_SAVED;
  }
  // No row came back: the database refused the change (for example, the session has just ended).
  if (!data) return NOT_SAVED;
  return { ok: true, name: data.full_name, phone: data.phone ?? "" };
}
