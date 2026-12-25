import { describe, expect, it } from "vitest";
import { axisMoney, linePath, niceTicks } from "../chart";

describe("niceTicks (cents)", () => {
  it("rounds to clean dollars that cover the data", () => {
    expect(niceTicks(0, 111_800)).toEqual([0, 50_000, 100_000, 150_000]);
    expect(niceTicks(0, 4_200)).toEqual([0, 2_000, 4_000, 6_000]);
  });

  it("needn't start at zero, and handles negatives and a flat line", () => {
    expect(niceTicks(650_000, 712_000)).toEqual([650_000, 675_000, 700_000, 725_000]);
    expect(niceTicks(-3_000, 5_000)[0]).toBeLessThanOrEqual(-3_000);
    const flat = niceTicks(5_000, 5_000);
    expect(flat[0]).toBeLessThan(flat.at(-1)!);
    expect(niceTicks(0, 0)).toEqual([0, 100]);
  });

  it("covers any range with a handful of ticks", () => {
    for (const [lo, hi] of [[0, 1], [0, 99_999_999], [123, 456], [-99_000, -1_000]]) {
      const t = niceTicks(lo, hi);
      expect(t[0]).toBeLessThanOrEqual(lo);
      expect(t.at(-1)).toBeGreaterThanOrEqual(hi);
      expect(t.length).toBeLessThanOrEqual(6);
    }
  });
});

describe("axisMoney", () => {
  it("is in full under $10,000 and compact once the axis reaches it", () => {
    expect([0, 150_000].map((c) => axisMoney(c, 150_000))).toEqual(["$0", "$1,500"]);
    expect([0, 1_250_000].map((c) => axisMoney(c, 1_250_000))).toEqual(["$0", "$12.5K"]);
    expect(axisMoney(-50_000, 50_000)).toBe("\u2212$500");
  });
});

describe("linePath", () => {
  it("maps x and value into the box, highest at the top, skipping gaps", () => {
    expect(linePath([{ x: 0, cents: 0 }, { x: 0.5, cents: 50 }, { x: 1, cents: 100 }], 0, 100)).toBe("M0,100 L50,50 L100,0");
    expect(linePath([{ x: 0, cents: 0 }, { x: 0.5, cents: 100 }, { x: 1, cents: null }], 0, 100)).toBe("M0,100 L50,0");
    expect(linePath([{ x: 0, cents: null }], 0, 100)).toBe("");
  });
});
