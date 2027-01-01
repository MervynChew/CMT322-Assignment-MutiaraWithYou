import { z } from "zod";
import { AREAS } from "@/lib/areas";
import type { FollowerCounts, FollowersFeed } from "@/lib/types";

/**
 * Turns the answer of the database function follower_counts into the shape the dashboard uses.
 * No server-only import here, so the tests can load it; the database call is in followers.ts, next to
 * this file.
 */

const count = z.number().int().nonnegative();
/** Every area must be in the answer: a missing number is a mistake, and must not look like "0 followers". */
const answerSchema = z.object({ people: count, areas: z.object(Object.fromEntries(AREAS.map((a) => [a.id, count]))) });

/** Throws when the answer is not what we expect. */
export function toFollowerCounts(raw: unknown): FollowerCounts {
  const { people, areas } = answerSchema.parse(raw);
  return { people, byArea: areas };
}

/** One bar for each area, the most followed first. The same number: in the order of the LRT line. */
export function followerBars({ byArea }: FollowerCounts) {
  return AREAS.map((a) => ({ label: a.name, value: byArea[a.id] })).sort((a, b) => b.value - a.value);
}

/** The numbers, or { status: "failed" }: then the dashboard shows no number at all, and does not crash. */
export async function readFollowers(load: () => Promise<FollowerCounts>): Promise<FollowersFeed> {
  try {
    return { status: "ok", counts: await load() };
  } catch {
    console.error("[followers] could not read the follower numbers");
    return { status: "failed" };
  }
}
