/** Sorting and page rules shared by the admin tables (announcements and reports). */

export type Sort<K extends string> = { key: K; dir: "asc" | "desc" };

/** Rows on one page of an admin table. */
export const PAGE_SIZE = 8;

/** A click on a column header: the same column turns the arrow, a new column starts with the largest first. */
export function nextSort<K extends string>(sort: Sort<K>, key: K): Sort<K> {
  return { key, dir: sort.key === key && sort.dir === "desc" ? "asc" : "desc" };
}

/** The rows of one page (0 is the first). A page that no longer exists, for example after a delete, gives the last page. */
export function pageOf<T>(rows: T[], page: number): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  return { rows: rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE), page: current, pages };
}
