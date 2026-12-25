import { describe, expect, it } from "vitest";
import { addMonths, daysInMonth, monthEnd, monthOf, monthTitle, parseMonth, shortMonth } from "../months";

describe("month keys (YYYY-MM)", () => {
  it("steps across years", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-12", -11)).toBe("2026-01");
  });

  it("knows month lengths, leap years included", () => {
    expect(daysInMonth("2026-02")).toBe(28);
    expect(daysInMonth("2028-02")).toBe(29);
    expect(monthEnd("2026-11")).toBe("2026-11-30");
    expect(monthOf("2026-11-30")).toBe("2026-11");
  });

  it("names them", () => {
    expect(monthTitle("2026-12")).toBe("December 2026");
    expect(shortMonth("2026-12")).toBe("Dec");
  });

  it("reads a month from the URL, and nothing that isn't one", () => {
    expect(parseMonth("2026-12")).toBe("2026-12");
    for (const bad of ["2026-13", "2026-00", "2026-1", "2026-12-01", "", undefined, ["2026-12"]]) expect(parseMonth(bad)).toBeNull();
  });
});
