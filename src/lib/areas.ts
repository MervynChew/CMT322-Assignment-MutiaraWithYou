import type { Area } from "./types";

/**
 * The 11 areas a citizen can follow, one after another along the LRT line: from the mainland,
 * through George Town, down to the south of the island. We group the stations by town, because
 * people know their town better than a station code.
 *
 * The same list is in the database (public.areas, migration create_areas), which refuses any other
 * area. To add one: a new migration, then a line here. tests/areas.test.ts fails if they differ.
 * lat and lng are the centre of the area, for the map.
 */
export const AREAS: Area[] = [
  // Stations: Penang Sentral, Jalan Bagan Luar
  { id: "butterworth", name: "Butterworth", lat: 5.3945, lng: 100.3655 },
  // KOMTAR
  { id: "george-town", name: "George Town", lat: 5.4146, lng: 100.3293 },
  // Macallum, Bandar Sri Pinang
  { id: "macallum", name: "Macallum", lat: 5.4035, lng: 100.3345 },
  // Sungai Pinang, East Jelutong, Penang Waterfront
  { id: "jelutong", name: "Jelutong", lat: 5.3885, lng: 100.3225 },
  // Gelugor, Jalan Universiti
  { id: "gelugor", name: "Gelugor", lat: 5.368, lng: 100.311 },
  // Batu Uban, Sungai Dua
  { id: "sungai-dua", name: "Sungai Dua", lat: 5.3555, lng: 100.2985 },
  // Sungai Nibong, Bukit Jambul
  { id: "sungai-nibong", name: "Sungai Nibong", lat: 5.3445, lng: 100.306 },
  // No station, but busy roads
  { id: "queensbay", name: "Queensbay", lat: 5.333, lng: 100.3065 },
  // SPICE, Jalan Tengah
  { id: "bayan-baru", name: "Bayan Baru", lat: 5.3215, lng: 100.2905 },
  // FIZ North, FIZ South, Sungai Tiram, Penang International Airport
  { id: "bayan-lepas", name: "Bayan Lepas", lat: 5.2955, lng: 100.265 },
  // Permatang Damar Laut, PSR-A
  { id: "batu-maung", name: "Batu Maung", lat: 5.2835, lng: 100.29 },
];

const AREA_IDS = new Set(AREAS.map((a) => a.id));

/** Is this the id of one of our areas? */
export const isAreaId = (id: string) => AREA_IDS.has(id);

/**
 * The location of an announcement, in words. An empty list means the notice is for all areas.
 * `max` keeps it short on small cards: "Jelutong, Gelugor +2".
 */
export function areaText(ids: string[], max = Infinity): string {
  if (ids.length === 0) return "All areas";
  const names = ids.map((id) => AREAS.find((a) => a.id === id)?.name ?? id);
  const more = names.length - max;
  return more > 0 ? `${names.slice(0, max).join(", ")} +${more}` : names.join(", ");
}

/** What the admin picked: null = nothing yet, [] = all areas, otherwise the chosen area ids. */
export type AreaChoice = string[] | null;

/**
 * One tap on an area in the location picker. Taking off the last area gives null (nothing picked),
 * never [] (all areas), so a notice can never reach everyone by accident.
 */
export function toggleArea(choice: AreaChoice, id: string): AreaChoice {
  const picked = choice ?? [];
  const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
  return next.length ? next : null;
}
