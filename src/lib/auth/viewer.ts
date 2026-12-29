import { z } from "zod";
import type { User, Viewer } from "@/lib/types";
import { followedAreasFromRow } from "@/lib/validation/area";
import { notificationsFromRow } from "@/lib/validation/notifications";

export const GUEST: Viewer = { role: "guest" };

// What we accept from the checked login token and from the profiles table.
// Anything else (a missing row, an unknown role) is treated as a guest, never as admin.
const claimsSchema = z.object({ sub: z.uuid(), email: z.string().optional() });
const profileRowSchema = z.object({
  full_name: z.string(),
  phone: z.string().nullable(),
  role: z.enum(["public", "admin"]),
  // When the account was made. A missing or broken date becomes null instead of failing the row,
  // because a date must never sign someone out.
  created_at: z.iso.datetime({ offset: true }).nullable().catch(null),
});

/** Builds the viewer from the verified login claims and the person's profiles row. */
export function toViewer(claims: unknown, profileRow: unknown): Viewer {
  const login = claimsSchema.safeParse(claims);
  const profile = profileRowSchema.safeParse(profileRow);
  if (!login.success || !profile.success) return GUEST;
  return {
    role: profile.data.role,
    id: login.data.sub,
    name: profile.data.full_name,
    email: login.data.email ?? "",
    phone: profile.data.phone ?? "",
    memberSince: profile.data.created_at,
    // Read on their own, so a missing or odd switch column falls back to its default.
    notifications: notificationsFromRow(profileRow),
    followedAreas: followedAreasFromRow(profileRow),
  };
}

/**
 * The screen's list of users: only whoever is signed in now, with the name, email, phone, switches and
 * followed areas that the server read from the database. So the next person on this browser never sees
 * someone else's account.
 */
export function viewerUsers(viewer: Viewer): User[] {
  if (viewer.role === "guest") return [];
  return [
    {
      id: viewer.id,
      name: viewer.name,
      email: viewer.email,
      phone: viewer.phone,
      notifications: { ...viewer.notifications },
      subscriptions: [...viewer.followedAreas],
    },
  ];
}
