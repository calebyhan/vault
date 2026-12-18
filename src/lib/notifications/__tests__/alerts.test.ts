import { describe, expect, it } from "vitest";
import { pushTiming } from "../alerts";

const settings = { quiet_hours_start: "22:00:00", quiet_hours_end: "08:00:00", time_zone: "America/New_York" };
const NIGHT = new Date("2026-12-18T04:00:00Z"); // 23:00 EST
const DAY = new Date("2026-12-18T17:00:00Z"); // 12:00 EST

describe("pushTiming", () => {
  it("pushes during the day", () => {
    expect(pushTiming("large_charge", DAY, settings)).toBe("now");
  });

  it("holds alerts during quiet hours", () => {
    expect(pushTiming("large_charge", NIGHT, settings)).toBe("hold");
    expect(pushTiming("weekly_recap", NIGHT, settings)).toBe("hold");
  });

  it("never holds a broken connection", () => {
    expect(pushTiming("connection_broken", NIGHT, settings)).toBe("now");
  });

  it("uses the defaults when there's no settings row yet", () => {
    expect(pushTiming("large_charge", NIGHT, null)).toBe("hold");
    expect(pushTiming("large_charge", DAY, null)).toBe("now");
  });
});
