import { z } from "zod";
import type { Viewer } from "@/lib/types";

/** Rules for the alerts in the bell, used by the Server Actions in src/lib/actions/alerts.ts. */

/**
 * "I have read this": one announcement, or null for all of them. `upTo` is the time of the newest alert
 * the person saw, so an edit that arrives a moment later stays unread. Extra fields are dropped.
 */
const markReadSchema = z.object({
  announcementId: z.uuid().nullable(),
  upTo: z.iso.datetime({ offset: true }),
});
export type MarkRead = z.infer<typeof markReadSchema>;

/** The checked request, or null when it is not one our own screen would send. */
export function parseMarkRead(input: unknown): MarkRead | null {
  return markReadSchema.safeParse(input).data ?? null;
}

/** Why this person has no alerts, or null when they do. Admins write the announcements, so they get none. */
export function alertReaderProblem(viewer: Viewer): string | null {
  if (viewer.role === "guest") return "Your session has ended. Sign in again to see your alerts.";
  if (viewer.role === "admin") return "Only citizens get these alerts.";
  return null;
}
