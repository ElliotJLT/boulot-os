import { describe, expect, it } from "vitest";
import { wakeWatch } from "./awake.js";

describe("wakeWatch", () => {
  it("counts time awake from the start while the heartbeat keeps coming", () => {
    let t = 1_000_000;
    const w = wakeWatch(() => t);
    for (let i = 0; i < 8; i++) {
      t += 15_000;
      w.beat();
    }
    expect(w.awakeFor()).toBe(120_000);
    expect(w.sleptSince(1_000_000)).toBe(false);
  });

  it("starts the count again after a gap, which is the lid having been shut", () => {
    let t = 0;
    const w = wakeWatch(() => t);
    t += 15_000;
    w.beat();
    // Seven hours pass with no beat, then the timers all fire at once.
    t += 7 * 3_600_000;
    expect(w.awakeFor()).toBe(0);
    t += 25_000;
    expect(w.awakeFor()).toBe(25_000);
  });

  it("tells a run that slept from one that did not", () => {
    let t = 0;
    const w = wakeWatch(() => t);
    const first = t;
    t += 10_000;
    w.beat();
    t += 3_600_000;
    expect(w.sleptSince(first)).toBe(true);
    const second = t;
    t += 30_000;
    expect(w.sleptSince(second)).toBe(false);
  });
});
