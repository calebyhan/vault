import { describe, expect, it } from "vitest";
import { REFRESH_COOLDOWN_MS, shouldRequestRefresh } from "../refresh";

const NOW = Date.parse("2026-12-18T12:00:00Z");

describe("shouldRequestRefresh", () => {
  it("asks the bank for fresh data at most once an hour per Item", () => {
    expect(REFRESH_COOLDOWN_MS).toBe(60 * 60 * 1000);
    expect(shouldRequestRefresh(null, ["transactions"], NOW)).toBe(true);
    expect(shouldRequestRefresh(new Date(NOW - 59 * 60_000).toISOString(), ["transactions"], NOW)).toBe(false);
    expect(shouldRequestRefresh(new Date(NOW - 61 * 60_000).toISOString(), ["transactions"], NOW)).toBe(true);
  });

  it("only refreshes Items with transactions (/transactions/refresh)", () => {
    expect(shouldRequestRefresh(null, ["investments"], NOW)).toBe(false);
  });
});
