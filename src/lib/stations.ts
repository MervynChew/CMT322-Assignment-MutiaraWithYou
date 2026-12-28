import type { LatLng, LrtNetwork, Station, StationLink } from "./types";

/**
 * Helpers for the Mutiara LRT line. The stations and the line themselves live in the database
 * (public.stations and public.station_links); src/lib/data/stations.ts reads them.
 */

export const findStation = (stations: Station[], code: string) => stations.find((s) => s.code === code);

/** The station codes of one route, in travel order. */
export function routeStations(links: StationLink[], route: StationLink["route"]): string[] {
  const pieces = links.filter((l) => l.route === route);
  return pieces.flatMap((l, i) => (l.from === pieces[i - 1]?.to ? [l.to] : [l.from, l.to]));
}

/**
 * The lines to draw on the map: the pieces between the stations, joined end to end.
 * Each piece starts and ends at the place its stations have now, not at its own saved ends. So when a
 * station moves in the database, the line moves with it. Only the bends in between are the saved ones.
 */
export function linePaths({ stations, links }: LrtNetwork): LatLng[][] {
  const places = new Map(stations.map((s) => [s.code, { lat: s.lat, lng: s.lng }]));
  const lines: LatLng[][] = [];
  let lastStop: string | null = null;
  for (const link of links) {
    const start = places.get(link.from);
    const end = places.get(link.to);
    if (!start || !end) continue;
    // Not where the last piece ended: another route, or a missing piece. Begin a new line there.
    if (link.from !== lastStop) lines.push([start]);
    lines[lines.length - 1].push(...link.path.slice(1, -1), end);
    lastStop = link.to;
  }
  return lines;
}

/**
 * The stages of building a station, in order. These names are our own: MRT Corp publishes no stages for
 * a station. They follow the usual order of building a raised station, in words that people understand:
 *   Site Preparation           clear the land, test the soil, move pipes and cables
 *   Foundation Works           bored piles and pile caps
 *   Station Structure          pillars, platforms and roof
 *   Systems and Interior Works track, power, signals, lifts and finishing
 *   Testing and Trial Runs     trains run without passengers
 *   Completed                  ready to operate
 *
 * The database saves the place in this list (0 to 5), so do not change the order without a migration.
 */
export const STATION_STAGES = [
  "Site Preparation",
  "Foundation Works",
  "Station Structure",
  "Systems and Interior Works",
  "Testing and Trial Runs",
  "Completed",
] as const;

/** The place of "Completed", the end. It is also the number of stages before it. */
export const COMPLETED_STAGE = STATION_STAGES.length - 1;

/** "Stage 2 of 5: Foundation Works", or "Completed, ready to operate". */
export const stageText = (stage: number) =>
  stage >= COMPLETED_STAGE ? "Completed, ready to operate" : `Stage ${stage + 1} of ${COMPLETED_STAGE}: ${STATION_STAGES[stage]}`;

/**
 * How full to draw the ring or bar of a station, from 0 to 100. It only shows which stage was reached.
 * Never write it as a percentage built: the stages do not take equally long.
 */
export const stageFill = (stage: number) => ((stage + 1) / STATION_STAGES.length) * 100;

/**
 * How much of the whole line is built. MRT Corp said 16% on 5 November 2026 (The Edge Malaysia,
 * theedgemalaysia.com/node/824753). When there is a newer figure, change both values together: the
 * screen always shows the month, so an old figure never looks new.
 */
export const LINE_BUILT = { percent: 16, asOf: "Nov 2026" };

/**
 * When a station opens. The Transport Ministry expects the line to open in December 2031 (The Star,
 * 24 June 2026), and Penang gave the same month for the sea link (Malay Mail, 4 November 2026).
 */
export const openingText = ({ openingUnknown }: Pick<Station, "openingUnknown">) => (openingUnknown ? "Not announced" : "December 2031");

/**
 * One published fact about the part of the line a station is on. Sources: the ground-breaking was on
 * 11 January 2025 (The Star); the start of the sea link is from the Penang state assembly (Malay Mail,
 * 4 November 2026).
 */
export function routeFact(links: StationLink[], code: string): string {
  if (routeStations(links, "main").includes(code)) return "On the main line, from Silicon Island to KOMTAR. The ground-breaking was in January 2025.";
  if (routeStations(links, "sea").includes(code)) return "On the sea link, from Macallum to Penang Sentral. Building is planned to start in the third quarter of 2027.";
  return "";
}
