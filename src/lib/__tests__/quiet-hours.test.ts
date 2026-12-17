import { describe, expect, it } from "vitest";
import { isWithinQuietHours } from "../notifications/quiet-hours";

const NY = { start: "22:00", end: "08:00", timeZone: "America/New_York" };

describe("isWithinQuietHours (default 22:00–08:00, America/New_York)", () => {
  it.each([
    // [utc instant, local time, expected]
    ["2026-12-17T03:00:00Z", "22:00 EST, start is inclusive", true],
    ["2026-12-17T02:59:00Z", "21:59 EST", false],
    ["2026-12-17T08:00:00Z", "03:00 EST", true],
    ["2026-12-17T12:59:00Z", "07:59 EST", true],
    ["2026-12-17T13:00:00Z", "08:00 EST, end is exclusive", false],
    ["2026-12-17T17:00:00Z", "12:00 EST", false],
  ])("%s (%s) → %s", (iso, _local, expected) => {
    expect(isWithinQuietHours(new Date(iso), NY)).toBe(expected);
  });

  describe("spring forward, Sun Mar 8 2026", () => {
    it("is quiet at 07:30 EST the day before", () => {
      expect(isWithinQuietHours(new Date("2026-03-07T12:30:00Z"), NY)).toBe(true);
    });
    it("is quiet at 03:30 EDT, just after the skipped hour", () => {
      expect(isWithinQuietHours(new Date("2026-03-08T07:30:00Z"), NY)).toBe(true);
    });
    it("ends at 08:00 EDT, which is 12:00 UTC", () => {
      expect(isWithinQuietHours(new Date("2026-03-08T11:59:00Z"), NY)).toBe(true);
      expect(isWithinQuietHours(new Date("2026-03-08T12:00:00Z"), NY)).toBe(false);
    });
  });

  describe("fall back, Sun Nov 1 2026", () => {
    it("ends at 08:00 EDT the day before, which is 12:00 UTC", () => {
      expect(isWithinQuietHours(new Date("2026-10-31T12:00:00Z"), NY)).toBe(false);
    });
    it("is quiet through the repeated 01:00 hour", () => {
      expect(isWithinQuietHours(new Date("2026-11-01T05:30:00Z"), NY)).toBe(true); // 01:30 EDT
      expect(isWithinQuietHours(new Date("2026-11-01T06:30:00Z"), NY)).toBe(true); // 01:30 EST
    });
    it("ends at 08:00 EST, which is 13:00 UTC", () => {
      expect(isWithinQuietHours(new Date("2026-11-01T12:59:00Z"), NY)).toBe(true);
      expect(isWithinQuietHours(new Date("2026-11-01T13:00:00Z"), NY)).toBe(false);
    });
    it("starts again at 22:00 EST, which is 03:00 UTC the next day", () => {
      expect(isWithinQuietHours(new Date("2026-11-02T02:59:00Z"), NY)).toBe(false);
      expect(isWithinQuietHours(new Date("2026-11-02T03:00:00Z"), NY)).toBe(true);
    });
  });
});

describe("isWithinQuietHours, other shapes", () => {
  it("handles a window that doesn't cross midnight", () => {
    const midday = { start: "12:00", end: "14:00", timeZone: "UTC" };
    expect(isWithinQuietHours(new Date("2026-12-17T11:59:00Z"), midday)).toBe(false);
    expect(isWithinQuietHours(new Date("2026-12-17T13:00:00Z"), midday)).toBe(true);
    expect(isWithinQuietHours(new Date("2026-12-17T14:00:00Z"), midday)).toBe(false);
  });

  it("treats equal start and end as no quiet hours", () => {
    const none = { start: "08:00", end: "08:00", timeZone: "UTC" };
    expect(isWithinQuietHours(new Date("2026-12-17T08:00:00Z"), none)).toBe(false);
    expect(isWithinQuietHours(new Date("2026-12-17T03:00:00Z"), none)).toBe(false);
  });

  it("accepts Postgres time values with seconds", () => {
    const pg = { start: "22:00:00", end: "08:00:00", timeZone: "America/New_York" };
    expect(isWithinQuietHours(new Date("2026-12-17T03:00:00Z"), pg)).toBe(true);
  });

  it("falls back to UTC for an unknown time zone instead of throwing", () => {
    const bad = { start: "22:00", end: "08:00", timeZone: "Not/AZone" };
    expect(isWithinQuietHours(new Date("2026-12-17T23:00:00Z"), bad)).toBe(true);
  });

  it("rejects a malformed time", () => {
    expect(() => isWithinQuietHours(new Date(), { start: "25:00", end: "08:00", timeZone: "UTC" })).toThrow();
  });
});
