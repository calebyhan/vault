import { describe, expect, it } from "vitest";
import { displayBalanceCents } from "../accounts";

const acct = (type: string, current: number | null, available: number | null = null) => ({
  type,
  current_balance: current,
  available_balance: available,
});

describe("displayBalanceCents", () => {
  it("shows available balance for checking and savings, falling back to current", () => {
    expect(displayBalanceCents(acct("depository", 1904.12, 1850))).toBe(185000);
    expect(displayBalanceCents(acct("depository", 236.43, null))).toBe(23643);
  });

  it("shows what's owed on cards and loans as a negative amount", () => {
    expect(displayBalanceCents(acct("credit", 512.75))).toBe(-51275);
    expect(displayBalanceCents(acct("loan", 1000))).toBe(-100000);
  });

  it("shows a card with a credit balance as positive", () => {
    expect(displayBalanceCents(acct("credit", -20))).toBe(2000);
  });

  it("shows investments at current value", () => {
    expect(displayBalanceCents(acct("investment", 5258))).toBe(525800);
  });

  it("returns null when the bank sent no balance", () => {
    expect(displayBalanceCents(acct("credit", null))).toBeNull();
    expect(displayBalanceCents(acct("depository", null, null))).toBeNull();
  });
});
