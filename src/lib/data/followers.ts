import "server-only";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { FollowerCounts, FollowersFeed } from "@/lib/types";
import { requireAdmin } from "./admin";
import { readFollowers, toFollowerCounts } from "./follower-feed";

/**
 * How many people get alerts about each area. Only for an admin who typed the 6-digit code; anyone
 * else gets an error here, and the database checks it again. It gives us only numbers: who follows an
 * area never leaves the database (migration create_follower_counts).
 */
async function loadFollowers(): Promise<FollowerCounts> {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("follower_counts");
  if (error) throw new Error(`follower counts failed (${error.code})`);
  return toFollowerCounts(data);
}

/** For the dashboard: the newest numbers on each visit, or { status: "failed" } with no crash. */
export async function getFollowers(): Promise<FollowersFeed> {
  await connection();
  return readFollowers(loadFollowers);
}
