import { TRAVEL_MODES } from "./mock-data";
import type { ClosureSegment, Roadblock, TravelMode } from "./types";

/**
 * Who a roadblock blocks: cars, motorcycles, pedestrians. The admin picks it once for the whole
 * roadblock, and every drawn line follows it, so the public always sees what the admin picked.
 */
type Blockable = Pick<Roadblock, "modes" | "segments">;

/** Always in the same order: car, motorcycle, pedestrian. */
export const sortModes = (modes: TravelMode[]) => TRAVEL_MODES.map((m) => m.value).filter((m) => modes.includes(m));

/** Who a drawn stretch blocks: the roadblock's choice. (Stretches saved before Dec 2026 can still have their own.) */
export const segmentModes = (rb: Pick<Roadblock, "modes">, seg: ClosureSegment): TravelMode[] =>
  seg.modes?.length ? seg.modes : rb.modes;

/** Everyone a roadblock blocks: what the public sees. */
export function effectiveModes(rb: Blockable): TravelMode[] {
  if (!rb.segments?.length) return rb.modes;
  return sortModes([...new Set(rb.segments.flatMap((s) => segmentModes(rb, s)))]);
}

/** The admin picks who is blocked. Lines that had their own setting lose it, so there is only one answer. */
export function blockTraffic<T extends Blockable>(rb: T, modes: TravelMode[]): T {
  return { ...rb, modes, segments: rb.segments?.map((s) => ({ ...s, modes: undefined })) };
}
