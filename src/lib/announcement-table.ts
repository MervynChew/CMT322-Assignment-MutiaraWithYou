import type { Sort } from "./table";
import type { Announcement } from "./types";

/** What the admin's announcements table shows: which rows, and in which order. */

export type AnnouncementLife = "active" | "upcoming" | "expired";
export type AnnouncementSortKey = "title" | "priority" | "date" | "status";
export type AnnouncementFilters = {
  q: string;
  priority: "all" | Announcement["priority"];
  life: "all" | AnnouncementLife;
  sort: Sort<AnnouncementSortKey>;
};

/** Is the notice running now, still to come, or over? The last day of the period still counts as active. */
export function lifecycle(a: Announcement, now: number): AnnouncementLife {
  const start = a.periodStart ? new Date(a.periodStart).getTime() : new Date(a.date).getTime();
  const end = a.periodEnd ? new Date(a.periodEnd).getTime() + 86_400_000 : Infinity;
  if (now < start) return "upcoming";
  if (now > end) return "expired";
  return "active";
}

// Sort by importance, not by the alphabet.
const PRIORITY_RANK: Record<Announcement["priority"], number> = { urgent: 3, important: 2, info: 1 };
const LIFE_RANK: Record<AnnouncementLife, number> = { active: 3, upcoming: 2, expired: 1 };

/** `now` is null until the browser knows the time. Until then no row has a status. */
export function announcementRows(list: Announcement[], { q, priority, life, sort }: AnnouncementFilters, now: number | null): Announcement[] {
  const needle = q.trim().toLowerCase();
  const posted = (a: Announcement) => new Date(a.date).getTime();
  const compare = (a: Announcement, b: Announcement): number => {
    switch (sort.key) {
      case "title": return a.title.localeCompare(b.title);
      case "priority": return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      case "status": return now === null ? 0 : LIFE_RANK[lifecycle(a, now)] - LIFE_RANK[lifecycle(b, now)];
      case "date": return posted(a) - posted(b);
    }
  };
  // filter makes a new list, so sorting it does not change the list from the server.
  return list
    .filter(
      (a) =>
        (priority === "all" || a.priority === priority) &&
        (life === "all" || (now !== null && lifecycle(a, now) === life)) &&
        (!needle || a.title.toLowerCase().includes(needle) || a.body.toLowerCase().includes(needle)),
    )
    .sort((a, b) => (sort.dir === "asc" ? compare(a, b) : compare(b, a)) || posted(b) - posted(a));
}
