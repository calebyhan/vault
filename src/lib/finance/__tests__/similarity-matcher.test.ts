import { describe, expect, it } from "vitest";
import { jaroWinkler, merchantSimilarity, similarMerchants, tokenSimilarity } from "../similarity-matcher";

describe("jaroWinkler (ported from v1)", () => {
  it("matches the textbook values", () => {
    expect(jaroWinkler("martha", "marhta")).toBeCloseTo(0.961, 3);
    expect(jaroWinkler("dixon", "dicksonx")).toBeCloseTo(0.813, 3);
    expect(jaroWinkler("same", "same")).toBe(1);
    expect(jaroWinkler("", "x")).toBe(0);
    expect(jaroWinkler("ab", "cd")).toBe(0);
    expect(jaroWinkler("a", "b")).toBe(0);
  });
});

describe("tokenSimilarity", () => {
  it("is the Jaccard overlap of words", () => {
    expect(tokenSimilarity("doordash chipotle", "chipotle doordash")).toBe(1);
    expect(tokenSimilarity("trader joes", "trader joes market")).toBeCloseTo(2 / 3);
    expect(tokenSimilarity("", "")).toBe(1);
    expect(tokenSimilarity("a", "")).toBe(0);
  });
});

describe("merchantSimilarity on merchant keys", () => {
  it("ranks the same merchant's variants high and different merchants low", () => {
    expect(merchantSimilarity("doordash", "doordash")).toBe(1);
    expect(merchantSimilarity("amazon mktp", "amazon marketplace")).toBe(0.95); // abbreviation expanded
    expect(merchantSimilarity("doordash chipotle", "dd doordash")).toBeGreaterThanOrEqual(0.33);
    expect(merchantSimilarity("doordash", "doordsh")).toBeGreaterThan(0.9);
    expect(merchantSimilarity("spotify", "chipotle")).toBeLessThan(0.7);
  });
});

describe("similarMerchants", () => {
  it("offers close merchant keys for a rule, best first, never the merchant itself", () => {
    const keys = ["doordash", "doordash chipotle", "doordsh", "dd doordash", "spotify", "chipotle", "trader joes"];
    // The plan's own example: "DOORDASH*CHIPOTLE" and "DD DOORDASH" are both DoorDash.
    expect(similarMerchants("doordash", keys)).toEqual(["doordsh", "dd doordash", "doordash chipotle"]);
    expect(similarMerchants("spotify", keys)).toEqual([]);
  });

  it("returns at most the limit", () => {
    const keys = ["shell 1", "shell 2", "shell 3", "shell 4", "shell 5"];
    expect(similarMerchants("shell", keys, { limit: 3 })).toHaveLength(3);
  });
});
