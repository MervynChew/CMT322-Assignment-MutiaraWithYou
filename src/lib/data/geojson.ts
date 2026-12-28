import type { LatLng } from "@/lib/types";

/**
 * GeoJSON is the standard way to write places, and what Supabase sends for a PostGIS column. It puts
 * longitude first; the map (Leaflet) uses latitude first.
 */
export type Position = [longitude: number, latitude: number];
export type GeoPoint = { type: "Point"; coordinates: Position };
export type GeoLine = { type: "LineString"; coordinates: Position[] };

export const fromPosition = ([lng, lat]: Position): LatLng => ({ lat, lng });
