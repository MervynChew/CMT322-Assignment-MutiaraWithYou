import type { Roadblock } from "@/lib/types";

/**
 * How far the work at a closed road is. These are our own simple words: MRT Corp's traffic notices give
 * a reason for a closure, but no phases. The database saves only the place in this list (phase_index).
 */
export const ROADBLOCK_PHASES = ["Just started", "In progress", "Halfway", "Almost finished", "Finished"] as const;

/** "Finished": only now can the admin mark the roadblock as done. */
export const FINISHED_PHASE = ROADBLOCK_PHASES.length - 1;

export const NOT_STARTED = "Not started yet";

type Work = Pick<Roadblock, "status" | "phaseIndex">;

/** The phase to show, as a place in the list. -1 = the closure begins later, so there is no phase yet. */
export const phaseOf = (rb: Work): number => (rb.status === "scheduled" ? -1 : rb.phaseIndex);

/** The phase in words. The start date decides "Not started yet"; nobody has to pick it. */
export const phaseText = (rb: Work): string => (rb.status === "scheduled" ? NOT_STARTED : ROADBLOCK_PHASES[rb.phaseIndex]);
