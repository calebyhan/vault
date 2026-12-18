import { describe, expect, it } from "vitest";
import { makeStream } from "@/test/factories";
import { addMonthsKey, isQuiet, nextOccurrence, periodDays, periodsPerYear } from "../cadence";

describe("cadence", () => {
  it("knows each frequency's period and yearly count", () => {
    expect([periodDays("WEEKLY"), periodDays("BIWEEKLY"), periodDays("MONTHLY"), periodDays("ANNUALLY")]).toEqual([7, 14, 30.4375, 365.25]);
    expect(periodDays("UNKNOWN")).toBeNull();
    expect([periodsPerYear("WEEKLY"), periodsPerYear("SEMI_MONTHLY"), periodsPerYear("MONTHLY"), periodsPerYear("ANNUALLY")]).toEqual([52, 24, 12, 1]);
    expect(periodsPerYear("UNKNOWN")).toBeNull();
  });

  it("adds months without running past the end of a short month", () => {
    expect(addMonthsKey("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsKey("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonthsKey("2027-11-30", 3)).toBe("2028-02-29");
  });

  it("steps to the next charge for each frequency", () => {
    expect(nextOccurrence("2026-12-01", "WEEKLY")).toBe("2026-12-08");
    expect(nextOccurrence("2026-12-01", "BIWEEKLY")).toBe("2026-12-15");
    expect(nextOccurrence("2026-12-01", "SEMI_MONTHLY")).toBe("2026-12-16");
    expect(nextOccurrence("2026-12-16", "SEMI_MONTHLY")).toBe("2027-01-01");
    expect(nextOccurrence("2026-12-01", "MONTHLY")).toBe("2027-01-01");
    expect(nextOccurrence("2026-12-01", "ANNUALLY")).toBe("2027-12-01");
    expect(nextOccurrence("2026-12-01", "UNKNOWN")).toBeNull();
  });

  it("calls a stream quiet after 1.5 cycles with no charge", () => {
    const monthly = makeStream({ frequency: "MONTHLY", lastDate: "2026-11-01" });
    expect(isQuiet(monthly, "2026-12-16")).toBe(false); // 45 days
    expect(isQuiet(monthly, "2026-12-17")).toBe(true); // 46 days > 45.66
    expect(isQuiet(makeStream({ lastDate: null }), "2026-12-17")).toBe(false);
    expect(isQuiet(makeStream({ frequency: "UNKNOWN", lastDate: "2025-01-01" }), "2026-12-17")).toBe(false);
  });
});
