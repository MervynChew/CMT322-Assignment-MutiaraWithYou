import { describe, expect, test } from "bun:test";
import { toNetwork, type StationLinkRow, type StationRow } from "@/lib/data/station-feed";
import { haversine, polylineLength } from "@/lib/geo";
import { findStation, linePaths, routeStations } from "@/lib/stations";
import type { LatLng, LrtNetwork } from "@/lib/types";

// The stations and the line live in the database. These tests read the rows from the migration file,
// turn them into the shape the map uses, and check that the line is really the Penang one.
const [file] = new Bun.Glob("*_station_places_and_line.sql").scanSync("supabase/migrations");
const sql = file ? await Bun.file(`supabase/migrations/${file}`).text() : "";

const flag = (text: string) => text === "true";
const stationRows: StationRow[] = [
  ...sql.matchAll(/\('([A-Z]\d\d)', (\d+), ([\d.]+), ([\d.]+), (true|false), (true|false), (true|false), (true|false), (?:'\{\}'|array\[(.*)\])\)/g),
].map(([, code, , lng, lat, interchange, depot, provisional, unknown, nearby]) => ({
  code,
  name: `Station ${code}`,
  location: { type: "Point", coordinates: [Number(lng), Number(lat)] },
  nearby: nearby ? [...nearby.matchAll(/'([^']+)'/g)].map((m) => m[1]) : [],
  interchange: flag(interchange),
  depot: flag(depot),
  provisional: flag(provisional),
  opening_unknown: flag(unknown),
  stage: null,
  updated_at: null,
}));
const linkRows: StationLinkRow[] = [...sql.matchAll(/\(\d+, '(\w+)', '(\w+)', '(main|sea)', 'LINESTRING\(([^)]+)\)'\)/g)].map(([, from, to, route, points]) => ({
  from_station: from,
  to_station: to,
  route: route as "main" | "sea",
  path: { type: "LineString", coordinates: points.split(",").map((p) => p.trim().split(/\s+/).map(Number) as [number, number]) },
}));
const network = (): LrtNetwork => toNetwork(stationRows, linkRows);
const at = (net: LrtNetwork, code: string) => findStation(net.stations, code)!;
const place = ({ lat, lng }: LatLng) => ({ lat, lng });

describe("the stations in the database", () => {
  test("there are 22, all in Penang, with latitude and longitude the right way round", () => {
    const { stations } = network();
    expect(stations).toHaveLength(22);
    for (const s of stations) {
      expect(s.lat).toBeWithin(5.2, 5.5);
      expect(s.lng).toBeWithin(100.2, 100.4);
    }
  });

  test("the published facts are kept", () => {
    const net = network();
    expect(net.stations.filter((s) => s.interchange).map((s) => s.code)).toEqual(["S19"]);
    expect(net.stations.filter((s) => s.depot).map((s) => s.code)).toEqual(["S11", "A01"]);
    expect(net.stations.filter((s) => s.provisional).map((s) => s.code)).toEqual(["S30", "A01"]);
    expect(net.stations.filter((s) => s.openingUnknown).map((s) => s.code)).toEqual(["S30"]);
    expect(at(net, "S11").nearby).toEqual(["Sungai Nibong bus terminal"]);
    expect(at(net, "S31").nearby).toHaveLength(3);
  });
});

describe("the line in the database", () => {
  test("has two routes that meet at Macallum, and passes every station", () => {
    const { links } = network();
    expect(links).toHaveLength(21);
    expect(routeStations(links, "sea")).toEqual(["S31", "S30", "S19"]);
    const main = routeStations(links, "main");
    expect([main[0], main[1], main.at(-1), main.length]).toEqual(["S20", "S19", "A01", 20]);
    expect(new Set([...routeStations(links, "sea"), ...main]).size).toBe(22);
  });

  test("every saved piece starts and ends at its stations", () => {
    const net = network();
    for (const link of net.links) {
      expect(haversine(link.path[0], at(net, link.from))).toBeLessThan(1);
      expect(haversine(link.path.at(-1)!, at(net, link.to))).toBeLessThan(1);
    }
  });

  test("is about as long as the published 29.67 km (that figure includes the track behind the last stations)", () => {
    const km = linePaths(network()).reduce((sum, line) => sum + polylineLength(line), 0) / 1000;
    expect(km).toBeGreaterThan(28.5);
    expect(km).toBeLessThan(30);
  });

  test("follows the real curves, with no jumps", () => {
    for (const line of linePaths(network())) {
      expect(line.length).toBeGreaterThan(50);
      for (let i = 1; i < line.length; i++) expect(haversine(line[i - 1], line[i])).toBeLessThan(1200);
    }
  });
});

describe("linePaths: the blue line on the map", () => {
  test("joins the pieces of a route into one line, from its first station to its last", () => {
    const net = network();
    const [sea, main] = linePaths(net);
    expect(linePaths(net)).toHaveLength(2);
    expect([sea[0], sea.at(-1)]).toEqual([place(at(net, "S31")), place(at(net, "S19"))]);
    expect([main[0], main.at(-1)]).toEqual([place(at(net, "S20")), place(at(net, "A01"))]);
  });

  test("when a station moves, the line moves with it", () => {
    const before = network();
    const moved = { lat: 5.4035, lng: 100.3275 };
    const net = toNetwork(
      stationRows.map((r) => (r.code === "S18" ? { ...r, location: { type: "Point" as const, coordinates: [moved.lng, moved.lat] as [number, number] } } : r)),
      linkRows,
    );
    const main = linePaths(net)[1];
    expect(main).toContainEqual(moved);
    expect(main).not.toContainEqual(place(at(before, "S18")));
    // Only that one point changed.
    expect(main).toHaveLength(linePaths(before)[1].length);
  });

  test("a missing piece leaves a gap instead of a straight line across the city", () => {
    const { stations, links } = network();
    const lines = linePaths({ stations, links: links.filter((l) => l.from !== "S14") });
    expect(lines).toHaveLength(3);
    expect(lines[1].at(-1)).toEqual(place(at({ stations, links }, "S14")));
    expect(lines[2][0]).toEqual(place(at({ stations, links }, "S13")));
  });

  test("a piece to a station that is not in the list is left out, not a crash", () => {
    const { stations, links } = network();
    expect(linePaths({ stations: stations.filter((s) => s.code !== "A01"), links })[1].at(-1)).toEqual(place(at({ stations, links }, "S02")));
  });
});
