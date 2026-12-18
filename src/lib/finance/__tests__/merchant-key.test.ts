import { describe, expect, it } from "vitest";
import { merchantKey } from "../merchant-key";

describe("merchantKey", () => {
  it.each([
    ["Starbucks", "starbucks"],
    ["STARBUCKS STORE #12345 SEATTLE WA", "starbucks seattle"],
    ["DOORDASH*CHIPOTLE", "doordash chipotle"],
    ["DD DOORDASH", "dd doordash"],
    ["SQ *CORNER CAFE", "corner cafe"],
    ["TST* BLUE PLATE 0042", "blue plate"],
    ["PAYPAL *STREAMINGCO 402-935-7733 CA", "streamingco"],
    ["Trader Joe's", "trader joes"],
    ["UBER   *TRIP  HELP.UBER.COM", "uber trip help uber com"],
    ["SHELL OIL 57444212500 NY 10001", "shell oil"],
    ["Zelle payment from J DOE", "zelle payment from j doe"],
  ])("%s → %s", (raw, key) => {
    expect(merchantKey(raw)).toBe(key);
  });

  it("returns null for empty input", () => {
    expect(merchantKey(null)).toBeNull();
    expect(merchantKey("")).toBeNull();
    expect(merchantKey("  #1234  ")).toBeNull();
  });

  it("is stable: normalizing a key again changes nothing", () => {
    for (const raw of ["STARBUCKS STORE #12345 SEATTLE WA", "SQ *CORNER CAFE", "Trader Joe's"]) {
      const once = merchantKey(raw)!;
      expect(merchantKey(once)).toBe(once);
    }
  });
});
