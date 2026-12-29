import "server-only";
import { z } from "zod";
import { mayOpenReportPhotos } from "@/lib/auth/admin-access";
import { createClient } from "@/lib/supabase/server";
import { getAdminCheck } from "./admin";
import { REPORT_PHOTO_BUCKET } from "./report-feed";

const photoId = z.uuid();

/**
 * One photo of a citizen report, or null when this person may not see it, when it does not exist, or
 * when it could not be read. All three look the same, so nobody can find out which photos exist.
 *
 * It is checked three times: here (who is asking), by the rule of the table report_images, and by the
 * rule of the private bucket.
 */
export async function getReportPhoto(id: string): Promise<Blob | null> {
  // getAdminCheck asks Supabase Auth itself (getUser), so a login cookie copied before sign-out fails.
  const { viewer, access } = await getAdminCheck();
  if (!mayOpenReportPhotos(viewer, access) || !photoId.safeParse(id).success) return null;

  const supabase = await createClient();
  const { data: row, error } = await supabase.from("report_images").select("path").eq("id", id).maybeSingle<{ path: string }>();
  if (error) console.error(`[reports] could not look up a photo: code=${error.code || "none"}`);
  if (!row) return null;

  const { data: photo, error: fileError } = await supabase.storage.from(REPORT_PHOTO_BUCKET).download(row.path);
  if (fileError) console.error("[reports] could not read a photo file");
  return photo;
}
