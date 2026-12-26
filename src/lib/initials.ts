/**
 * Up to two capital letters for a person's avatar circle: the first letter of each of the first
 * two words that start with a letter. "Nur Aisyah binti Ahmad" gives "NA", "Kumar" gives "K".
 * Words such as "(Ops)" or "@" are skipped, and letters of any language work.
 * A name with no letters gives "?", so the circle is never empty.
 */
export function initialsOf(name: string): string {
  const letters = name
    .split(/\s+/)
    // Array.from splits by whole characters, so a letter made of two code units stays whole.
    .map((word) => Array.from(word)[0] ?? "")
    .filter((first) => /\p{L}/u.test(first));
  return letters.slice(0, 2).join("").toUpperCase() || "?";
}
