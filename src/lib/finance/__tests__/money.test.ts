import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { formatCents, splitCents, toCents } from "../money";

describe("toCents", () => {
  it.each([
    [12.99, 1299],
    ["12.99", 1299],
    [0.1 + 0.2, 30],
    [1.005, 101],
    ["12.995", 1300],
    [-5, -500],
    [-0.015, -2],
    [0, 0],
    ["1904.12", 190412],
    [1e6, 100000000],
  ])("%s → %s", (input, cents) => {
    expect(toCents(input)).toBe(cents);
  });

  it("passes null through", () => {
    expect(toCents(null)).toBeNull();
    expect(toCents(undefined)).toBeNull();
  });

  it("rejects things that aren't amounts", () => {
    expect(() => toCents("abc")).toThrow();
    expect(() => toCents(Number.NaN)).toThrow();
    expect(() => toCents(Infinity)).toThrow();
    expect(() => toCents("1e999")).toThrow(); // overflows to Infinity in exponent form
    expect(toCents("1.5e2")).toBe(15_000);
  });

  it("property: cents in equals cents out (number and string forms)", () => {
    fc.assert(
      fc.property(fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }), (cents) => {
        expect(toCents(cents / 100)).toBe(cents);
        expect(toCents((cents / 100).toFixed(2))).toBe(cents);
      })
    );
  });
});

describe("formatCents", () => {
  it("formats list amounts with cents and grouping, minus as U+2212", () => {
    expect(formatCents(190412)).toBe("1,904.12");
    expect(formatCents(-8640)).toBe("−86.40");
    expect(formatCents(5)).toBe("0.05");
  });

  it("formats hero amounts in whole dollars with a $", () => {
    expect(formatCents(128449, { dollars: true, whole: true })).toBe("$1,284");
    expect(formatCents(-12000, { dollars: true, whole: true })).toBe("−$120");
  });

  it("marks inflows with + when asked", () => {
    expect(formatCents(30000, { sign: "always" })).toBe("+300.00");
    expect(formatCents(-30000, { sign: "always" })).toBe("−300.00");
  });

  it("property: formatting then parsing gives the same cents", () => {
    fc.assert(
      fc.property(fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }), (cents) => {
        const text = formatCents(cents).replace("−", "-").replaceAll(",", "");
        expect(toCents(text)).toBe(cents);
      })
    );
  });
});

describe("splitCents", () => {
  it("splits whole and cents so the cents can be set in ink-soft", () => {
    expect(splitCents(190412)).toEqual({ whole: "1,904", cents: ".12", negative: false });
    expect(splitCents(-8640)).toEqual({ whole: "86", cents: ".40", negative: true });
  });
});
