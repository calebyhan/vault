import { describe, expect, it } from "vitest";
import { shortDate, weekdayDate } from "../date-key";

describe("date-key formatting", () => {
  it("formats without shifting the day", () => {
    expect(shortDate("2027-01-02")).toBe("Jan 2");
    expect(weekdayDate("2026-12-21")).toBe("Mon, Dec 21");
  });
});
