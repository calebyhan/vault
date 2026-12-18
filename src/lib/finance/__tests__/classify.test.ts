import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { makeAccount, makeTx } from "@/test/factories";
import { collegeStudent, IDS } from "@/test/scenario";
import { makeClassifier } from "../classify";

const s = collegeStudent();
const classifier = makeClassifier(s.txs, s.accounts);
const tx = (id: string) => s.txs.find((t) => t.id === id)!;
const kind = (id: string) => classifier.kind(tx(id));

describe("isSpending / isIncome on the scenario", () => {
  it("counts parents' Zelle and payroll as income", () => {
    expect(kind("zelle-nov")).toBe("income");
    expect(kind("payroll-dec")).toBe("income");
  });

  it("counts everyday charges as spending, and a refund as (negative) spending", () => {
    expect(kind("dd-tue-0")).toBe("spending");
    expect(kind("dd-pending")).toBe("spending");
    expect(kind("headphones-refund")).toBe("spending");
  });

  it("leaves a card payment out of both, on each side", () => {
    expect(kind("freedom-pay-out")).toBe("other");
    expect(kind("freedom-pay-in")).toBe("other");
  });

  it("leaves a move to savings out of both (matched within 3 days)", () => {
    expect(kind("savings-out")).toBe("other");
    expect(kind("savings-in")).toBe("other");
  });

  it("leaves anything on an investment account out of the budget", () => {
    expect(kind("dividend")).toBe("other");
  });
});

describe("own-transfer matching", () => {
  const checking = makeAccount({ id: "c" });
  const savings = makeAccount({ id: "s", subtype: "savings" });
  const accounts = [checking, savings];
  const inflow = makeTx({ id: "in", accountId: "s", date: "2026-12-10", amountCents: -10_000, category: "TRANSFER_IN" });

  it("matches a transfer out of the same size on another account up to 3 days apart", () => {
    for (const date of ["2026-12-07", "2026-12-13"]) {
      const out = makeTx({ accountId: "c", date, amountCents: 10_000, category: "TRANSFER_OUT" });
      expect(makeClassifier([inflow, out], accounts).kind(inflow)).toBe("other");
    }
  });

  it("doesn't match 4 days apart, a different amount, or the same account", () => {
    const cases = [
      makeTx({ accountId: "c", date: "2026-12-14", amountCents: 10_000, category: "TRANSFER_OUT" }),
      makeTx({ accountId: "c", date: "2026-12-10", amountCents: 10_001, category: "TRANSFER_OUT" }),
      makeTx({ accountId: "s", date: "2026-12-10", amountCents: 10_000, category: "TRANSFER_OUT" }),
    ];
    for (const out of cases) expect(makeClassifier([inflow, out], accounts).kind(inflow)).toBe("income");
  });

  it("never lets a purchase of the same amount cancel money from my parents", () => {
    const zelle = makeTx({ accountId: "c", date: "2026-12-01", amountCents: -30_000, category: "TRANSFER_IN" });
    const purchase = makeTx({ accountId: "s", date: "2026-12-02", amountCents: 30_000, category: "GENERAL_MERCHANDISE" });
    expect(makeClassifier([zelle, purchase], accounts).kind(zelle)).toBe("income");
  });

  it("uses each outflow for one inflow only", () => {
    const a = makeTx({ id: "a", accountId: "s", date: "2026-12-10", amountCents: -10_000, category: "TRANSFER_IN" });
    const b = makeTx({ id: "b", accountId: "s", date: "2026-12-11", amountCents: -10_000, category: "TRANSFER_IN" });
    const out = makeTx({ accountId: "c", date: "2026-12-10", amountCents: 10_000, category: "TRANSFER_OUT" });
    const c = makeClassifier([a, b, out], accounts);
    expect([c.kind(a), c.kind(b)]).toEqual(["other", "income"]);
  });
});

describe("overrides win", () => {
  it("income_override false makes a Zelle not income; true makes a refund income, not spending", () => {
    const zelle = { ...tx("zelle-nov"), incomeOverride: false };
    const refund = { ...tx("headphones-refund"), incomeOverride: true };
    const c = makeClassifier([...s.txs, zelle, refund], s.accounts);
    expect(c.kind(zelle)).toBe("other");
    expect(c.kind(refund)).toBe("income");
  });

  it("spending_override false takes a paid-back dinner out; true puts a Zelle to a friend in", () => {
    const dinner = { ...tx("chipotle-0"), spendingOverride: false };
    const toFriend = makeTx({ accountId: IDS.checking, amountCents: 4000, category: "TRANSFER_OUT", spendingOverride: true });
    const c = makeClassifier([...s.txs, dinner, toFriend], s.accounts);
    expect(c.kind(dinner)).toBe("other");
    expect(c.kind(toFriend)).toBe("spending");
  });

  it("an unknown account is treated like a non-investment account", () => {
    expect(makeClassifier([], []).kind(makeTx({ accountId: "nowhere" }))).toBe("spending");
  });
});

describe("properties", () => {
  const categories = ["FOOD_AND_DRINK", "TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS", "INCOME", "TRAVEL", null];
  const txArb = fc.record({
    accountId: fc.constantFrom("c", "s", "i"),
    amountCents: fc.integer({ min: -100_000, max: 100_000 }),
    category: fc.constantFrom(...categories),
    incomeOverride: fc.constantFrom(null, true, false),
    spendingOverride: fc.constantFrom(null, true, false),
    date: fc.constantFrom("2026-12-01", "2026-12-02", "2026-12-05"),
  });
  const accounts = [makeAccount({ id: "c" }), makeAccount({ id: "s" }), makeAccount({ id: "i", type: "investment" })];

  it("isSpending and isIncome are never both true for one transaction", () => {
    fc.assert(
      fc.property(fc.array(txArb, { maxLength: 12 }), (rows) => {
        const txs = rows.map((r) => makeTx(r));
        const c = makeClassifier(txs, accounts);
        return txs.every((t) => !(c.isSpending(t) && c.isIncome(t)));
      })
    );
  });
});
