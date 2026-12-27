import { describe, expect, test } from "bun:test";
import { blockTraffic, effectiveModes } from "@/lib/blocked-traffic";
import type { ClosureSegment, Roadblock } from "@/lib/types";

// Who a roadblock blocks. The admin picks it once; the public must see exactly that.
const line = (id: string, modes?: ClosureSegment["modes"]): ClosureSegment => ({ id, kind: "full", road: "Jalan Sungai Dua", path: [], lengthM: 100, modes });
const rb = (patch: Partial<Roadblock>) => ({ modes: ["car", "motorcycle"], segments: [], ...patch }) as Roadblock;

describe("blockTraffic: the admin picks who is blocked", () => {
  test("after a line was drawn, the public sees the new choice, not the old one of the line", () => {
    const drawn = rb({ segments: [line("s1", ["car", "motorcycle"])] });
    expect(effectiveModes(blockTraffic(drawn, ["car", "pedestrian"]))).toEqual(["car", "pedestrian"]);
  });

  test("it counts for every drawn line", () => {
    const drawn = rb({ segments: [line("s1", ["car"]), line("s2", ["pedestrian"])] });
    expect(effectiveModes(blockTraffic(drawn, ["motorcycle"]))).toEqual(["motorcycle"]);
  });

  test("a line drawn later blocks the same traffic", () => {
    const picked = blockTraffic(rb({}), ["pedestrian"]);
    expect(effectiveModes({ ...picked, segments: [line("s1")] })).toEqual(["pedestrian"]);
  });

  test("nothing else on the roadblock changes", () => {
    const drawn = rb({ road: "Jalan Sungai Dua", radiusM: 300, segments: [line("s1", ["car"])] });
    const { modes, segments, ...rest } = blockTraffic(drawn, ["pedestrian"]);
    expect(rest).toEqual({ road: "Jalan Sungai Dua", radiusM: 300 } as typeof rest);
    expect(modes).toEqual(["pedestrian"]);
    expect(segments?.[0]).toMatchObject({ id: "s1", kind: "full", road: "Jalan Sungai Dua", lengthM: 100 });
  });
});

describe("effectiveModes: what the public sees", () => {
  test("with nothing drawn: the choice for the whole roadblock", () => {
    expect(effectiveModes(rb({ modes: ["pedestrian"] }))).toEqual(["pedestrian"]);
  });

  test("older roadblocks can have lines with their own traffic: together", () => {
    expect(effectiveModes(rb({ segments: [line("s1", ["pedestrian"]), line("s2", ["car"])] }))).toEqual(["car", "pedestrian"]);
  });
});
