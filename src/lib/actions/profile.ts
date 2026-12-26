"use server";

import { profileEditor } from "@/lib/auth/admin-access";
import { checkBeforePasswordChange } from "@/lib/auth/current-password";
import { authLogLine, passwordChangeError, type PasswordField } from "@/lib/auth/messages";
import { getAdminCheck } from "@/lib/data/admin";
import { createPasswordCheckClient } from "@/lib/supabase/password-check";
import { createClient } from "@/lib/supabase/server";
import type { Notifications } from "@/lib/types";
import { passwordChangeSchema } from "@/lib/validation/auth";
import {
  NOTIFICATION_SELECT,
  notificationChangeProblem,
  notificationChangeSchema,
  notificationsFromRow,
  toNotificationUpdate,
} from "@/lib/validation/notifications";
import { profileUpdateSchema, toProfileRow } from "@/lib/validation/profile";

/**
 * Changes to the signed-in person's own account, for citizens and admins: name and phone
 * (saved in our `profiles` table) and the password (kept by Supabase Auth).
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

  // 3. Save. The row is the signed-in person's own id, never one from the browser. Removing the phone
  //    also turns WhatsApp and SMS off in the same save (see toProfileRow). In the database, Row Level
  //    Security allows a person to change only their own row, and never their role.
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

/** On success: all four switches, as the database now holds them. */
export type NotificationResult = { ok: true; notifications: Notifications } | { ok: false; error: string };

const SETTING_NOT_SAVED = { ok: false, error: "We couldn't save that setting. Try again." } as const;

/**
 * Saves one notification switch (Email, WhatsApp, SMS or Smart location) for the signed-in person.
 * Nothing is sent yet (FR-15). When sending is built, it must still check the phone number and the
 * role at sending time, because the database itself does not stop these switches being on.
 */
export async function updateNotification(input: unknown): Promise<NotificationResult> {
  // 1. Who is asking? The same check as for name and phone: a guest is refused, and an admin
  //    must have passed the 6-digit code step.
  const { viewer, access } = await getAdminCheck();
  const editor = profileEditor(viewer, access);
  if ("error" in editor) return { ok: false, error: editor.error };
  // profileEditor has already refused guests; this line only tells TypeScript so.
  if (viewer.role === "guest") return SETTING_NOT_SAVED;

  // 2. Only the four switch names and true/false are accepted, so no other column can be reached.
  const parsed = notificationChangeSchema.safeParse(input);
  if (!parsed.success) return SETTING_NOT_SAVED;

  // 3. May this switch go on? Admins get email only; WhatsApp and SMS need a phone number.
  //    The role and phone come from the database on this request, never from the browser.
  const problem = notificationChangeProblem(parsed.data, viewer);
  if (problem) return { ok: false, error: problem };

  // 4. Save that one column, in the person's own row (their id from the server, never from the
  //    browser). In the database, Row Level Security and the column rights check this again.
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .update(toNotificationUpdate(parsed.data))
    .eq("id", editor.id)
    .select(NOTIFICATION_SELECT)
    .maybeSingle();
  if (error) {
    console.error(`[profile] notification update failed: code=${error.code ?? "none"}`);
    return SETTING_NOT_SAVED;
  }
  // No row came back: the database refused the change (for example, the session has just ended).
  if (!data) return SETTING_NOT_SAVED;
  return { ok: true, notifications: notificationsFromRow(data) };
}

/** On success: whether Supabase also signed out this person's other devices. */
export type PasswordResult = { ok: true; otherDevicesSignedOut: boolean } | { ok: false; error: string; field?: PasswordField };

export async function changePassword(input: unknown): Promise<PasswordResult> {
  // 1. Who is asking? The same check as for name and phone: a guest is refused, and an admin
  //    must have passed the 6-digit code step.
  const { viewer, access } = await getAdminCheck();
  const editor = profileEditor(viewer, access);
  if ("error" in editor) return { ok: false, error: editor.error };

  // 2. Check the input on the server, even though the form checked it already.
  const parsed = passwordChangeSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path[0];
    return {
      ok: false,
      error: issue?.message ?? "Check the form and try again.",
      field: field === "currentPassword" || field === "newPassword" ? field : undefined,
    };
  }

  // 3. First: is the current password right? Only then: is the new one the same as it?
  //    We check the current password ourselves, so a stolen login cookie alone is not enough to lock
  //    someone out: we sign in once more with it, on a separate client that keeps nothing, so the
  //    person's own login is untouched. This works even if the Supabase dashboard setting is off.
  //    The email comes from Supabase Auth (getUser, in step 1), never from the browser.
  const email = viewer.role === "guest" ? "" : viewer.email;
  if (!email) return { ok: false, error: "We couldn't change your password. Try again." };
  const problem = await checkBeforePasswordChange(createPasswordCheckClient().auth, email, parsed.data);
  if (problem) return { ok: false, error: problem.message, field: problem.field };

  // 4. Ask Supabase to change it. We send the current password too, so Supabase checks it again
  //    when the setting "Require current password when updating" is on: two locks, not one.
  //    The password is never saved or logged by us.
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.newPassword,
    current_password: parsed.data.currentPassword,
  });
  if (error) {
    console.error(authLogLine("password-change", error));
    const { message, field } = passwordChangeError(error);
    return { ok: false, error: message, field };
  }

  // 5. Sign out every other device (another phone, a shared computer). Anyone who knew the old
  //    password is pushed out. "others" keeps this browser signed in.
  const { error: othersError } = await supabase.auth.signOut({ scope: "others" });
  if (othersError) console.error(authLogLine("sign-out", othersError));
  return { ok: true, otherDevicesSignedOut: !othersError };
}
