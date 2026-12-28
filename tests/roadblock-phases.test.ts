import { describe, expect, test } from "bun:test";
import { FINISHED_PHASE, phaseOf, phaseText, ROADBLOCK_PHASES } from "@/lib/roadblock-phases";

// The five simple steps the public sees for a closed road.
describe("roadblock phases", () => {
  test("go from just started to finished", () => {
    expect(ROADBLOCK_PHASES).toEqual(["Just started", "In progress", "Halfway", "Almost finished", "Finished"]);
    expect(ROADBLOCK_PHASES[FINISHED_PHASE]).toBe("Finished");
  });

  test("a closure that is going on shows the phase the admin picked", () => {
    expect(phaseText({ status: "active", phaseIndex: 2 })).toBe("Halfway");
    expect(phaseOf({ status: "active", phaseIndex: 2 })).toBe(2);
  });

  test("a closure that begins later shows no phase, whatever number is saved", () => {
    expect(phaseText({ status: "scheduled", phaseIndex: 2 })).toBe("Not started yet");
    expect(phaseOf({ status: "scheduled", phaseIndex: 2 })).toBe(-1);
  });

  test("finished work shows as finished", () => {
    expect(phaseText({ status: "completed", phaseIndex: FINISHED_PHASE })).toBe("Finished");
  });
});
