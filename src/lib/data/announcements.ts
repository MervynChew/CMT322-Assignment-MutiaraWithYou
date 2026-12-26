import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { createPublicClient } from "@/lib/supabase/public";
import type { Announcement, AnnouncementFeed } from "@/lib/types";
import {
  ANNOUNCEMENT_COLUMNS,
  ANNOUNCEMENT_PDF_BUCKET,
  ANNOUNCEMENTS_TAG,
  readFeed,
  toAnnouncement,
  type AnnouncementRow,
} from "./announcement-feed";

/** Enough for the home page and the admin list; older notices are not shown. */
const MAX_ANNOUNCEMENTS = 200;

/**
 * The announcement list, newest first, from public.announcements.
 * Everyone may read it (guests too), so there is no role check here: the database rule
 * "Anyone can read announcements" allows it, and nothing private is in the table.
 *
 * Kept in the shared Next.js cache, because it is the same for everyone. A change made through our
 * Server Actions clears it at once (updateTag); a change made in the Supabase dashboard shows
 * within about a minute ("minutes" profile).
 * It throws when the database fails, so a failure is never kept in the cache.
 */
async function loadAnnouncements(): Promise<Announcement[]> {
  "use cache";
  cacheTag(ANNOUNCEMENTS_TAG);
  cacheLife("minutes");

  const supabase = createPublicClient();
  const { data, error } = await supabase
    .from("announcements")
    .select(ANNOUNCEMENT_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(MAX_ANNOUNCEMENTS)
    .overrideTypes<AnnouncementRow[], { merge: false }>();
  if (error) throw new Error(`announcements query failed (${error.code})`);

  const bucket = supabase.storage.from(ANNOUNCEMENT_PDF_BUCKET);
  return (data ?? []).map((row) => toAnnouncement(row, (path) => bucket.getPublicUrl(path).data.publicUrl));
}

/**
 * For pages: the announcement list, or { status: "failed" } with no crash.
 * connection() makes it run for each visit (inside a <Suspense> boundary), not once at build
 * time, so a database problem during the build can never get stuck in the page itself.
 */
export async function getAnnouncements(): Promise<AnnouncementFeed> {
  await connection();
  return readFeed(loadAnnouncements);
}
