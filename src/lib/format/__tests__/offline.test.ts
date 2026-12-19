import { describe, expect, it } from "vitest";
import { offlineTitle } from "@/lib/format/offline";

const NY = "America/New_York";

describe("offlineTitle", () => {
  it("says when the page on screen was loaded, the same day", () => {
    expect(offlineTitle("2026-12-19T14:14:00Z", new Date("2026-12-19T20:00:00Z"), NY)).toBe("Offline, as of 9:14 am");
    expect(offlineTitle("2026-12-19T23:05:00Z", new Date("2026-12-20T01:00:00Z"), NY)).toBe("Offline, as of 6:05 pm");
  });

  it("adds the date when it was another day", () => {
    expect(offlineTitle("2026-12-17T14:14:00Z", new Date("2026-12-19T20:00:00Z"), NY)).toBe("Offline, as of Dec 17, 9:14 am");
  });

  it("falls back when the page has no time on it", () => {
    expect(offlineTitle(null, new Date("2026-12-19T20:00:00Z"), NY)).toBe("You’re offline");
    expect(offlineTitle("not a date", new Date("2026-12-19T20:00:00Z"), NY)).toBe("You’re offline");
  });
});
