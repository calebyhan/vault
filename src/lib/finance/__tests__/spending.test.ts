import { describe, expect, it } from "vitest";
import { makeAccount, makeTx } from "@/test/factories";
import { merchantHistory, monthlyTotals, monthSpending } from "../spending";
import type { FinTx } from "../types";

const accounts = [makeAccount({ id: "acct-checking" }), makeAccount({ id: "acct-broker", type: "investment" })];
const food = (date: string, dollars: number, group: "GROCERIES" | "RESTAURANTS", o: Partial<FinTx> = {}) =>
  makeTx({ date, amountCents: dollars * 100, category: "FOOD_AND_DRINK", spendingGroup: group, merchantKey: group.toLowerCase(), merchantName: group, ...o });

// Worked by hand. History starts Aug 15, so August is only partly there and never averaged.
const txs = [
  food("2026-08-20", 999, "GROCERIES"),
  food("2026-09-10", 100, "GROCERIES"),
  food("2026-09-25", 50, "RESTAURANTS"),
  food("2026-10-10", 200, "GROCERIES"),
  food("2026-11-10", 300, "GROCERIES"),
  // Bought in November, posted in December: November's.
  food("2026-12-02", 90, "RESTAURANTS", { authorizedDate: "2026-11-30" }),
  food("2026-12-05", 150, "GROCERIES"),
  food("2026-12-12", 30, "RESTAURANTS"),
  // Dated after today: not spent yet.
  food("2026-12-19", 77, "RESTAURANTS"),
];
const START = "2026-08-15";
const TODAY = "2026-12-18";

describe("monthSpending: a month still going", () => {
  const m = monthSpending(txs, accounts, "2026-12", TODAY, START);

  it("counts through today, against the same days of earlier whole months", () => {
    expect(m).toMatchObject({ through: "2026-12-18", complete: false, spentCents: 18_000, usualCents: 20_000, usualMonths: 3 });
  });

  it("does the same for each group, largest first", () => {
    expect(m.groups).toEqual([
      { group: "GROCERIES", cents: 15_000, usualCents: 20_000 },
      { group: "RESTAURANTS", cents: 3_000, usualCents: 0 },
    ]);
  });

  it("adds up day by day: nothing after today, while the usual line runs to a whole month", () => {
    expect(m.days).toHaveLength(31);
    expect(m.days[3]).toEqual({ date: "2026-12-04", cents: 0, usualCents: 0 });
    expect(m.days[4].cents).toBe(15_000);
    expect(m.days[8].usualCents).toBe(0);
    expect(m.days[9].usualCents).toBe(20_000);
    expect(m.days[17].cents).toBe(18_000);
    expect(m.days[18].cents).toBeNull();
    // (150 + 200 + 390) / 3
    expect(m.days[30]).toEqual({ date: "2026-12-31", cents: null, usualCents: 24_667 });
  });
});

describe("monthSpending: a finished month", () => {
  it("compares whole months, and keeps a charge in the month it was made", () => {
    const m = monthSpending(txs, accounts, "2026-11", TODAY, START);
    expect(m).toMatchObject({ through: "2026-11-30", complete: true, spentCents: 39_000, usualCents: 17_500, usualMonths: 2 });
  });

  it("compares February's last day with whole longer months", () => {
    const rows = [food("2025-12-31", 40, "GROCERIES"), food("2026-01-31", 60, "GROCERIES"), food("2026-02-01", 10, "GROCERIES")];
    const m = monthSpending(rows, accounts, "2026-02", TODAY, "2025-12-01");
    expect(m.days).toHaveLength(28);
    expect(m.days[26].usualCents).toBe(0);
    expect(m.days[27].usualCents).toBe(5_000);
    expect(m.usualCents).toBe(5_000);
  });

  it("calls nothing usual with under two whole months behind it", () => {
    const m = monthSpending(txs, accounts, "2026-10", TODAY, START);
    expect(m).toMatchObject({ spentCents: 20_000, usualCents: null, usualMonths: 1 });
    expect(m.groups).toEqual([{ group: "GROCERIES", cents: 20_000, usualCents: null }]);
    expect(m.days.every((d) => d.usualCents === null)).toBe(true);
    expect(monthSpending([], accounts, "2026-10", TODAY, null).usualCents).toBeNull();
  });

  it("looks back at most six months", () => {
    const rows = Array.from({ length: 8 }, (_, i) => food(`2026-0${i + 1}-05`, i === 0 ? 7000 : 100, "GROCERIES"));
    expect(monthSpending(rows, accounts, "2026-08", TODAY, "2026-01-01")).toMatchObject({ usualCents: 10_000, usualMonths: 6 });
  });
});

describe("monthSpending: what counts", () => {
  it("nets refunds, and leaves out transfers, income and charges marked not spending", () => {
    const rows = [
      makeTx({ date: "2026-12-01", amountCents: 5_000 }),
      makeTx({ date: "2026-12-02", amountCents: -2_000 }),
      makeTx({ date: "2026-12-03", amountCents: 9_900, category: "TRANSFER_OUT" }),
      makeTx({ date: "2026-12-04", amountCents: -40_000, category: "INCOME" }),
      makeTx({ date: "2026-12-05", amountCents: 8_800, spendingOverride: false }),
      makeTx({ date: "2026-12-06", amountCents: 7_700, accountId: "acct-broker" }),
    ];
    expect(monthSpending(rows, accounts, "2026-12", TODAY, null)).toMatchObject({
      spentCents: 3_000,
      groups: [{ group: "GENERAL_MERCHANDISE", cents: 3_000, usualCents: null }],
    });
  });

  it("keeps a group I usually spend on, even with nothing this month", () => {
    const rows = [food("2026-10-02", 80, "GROCERIES"), food("2026-11-02", 80, "GROCERIES"), food("2026-12-02", 20, "RESTAURANTS")];
    expect(monthSpending(rows, accounts, "2026-12", TODAY, "2026-10-01").groups).toEqual([
      { group: "RESTAURANTS", cents: 2_000, usualCents: 0 },
      { group: "GROCERIES", cents: 0, usualCents: 8_000 },
    ]);
  });

  it("totals merchants by key, counting charges and not refunds", () => {
    const at = (key: string | null, cents: number, name: string) => makeTx({ date: "2026-12-03", merchantKey: key, merchantName: null, name, amountCents: cents });
    const rows = [at("shop", 5_000, "SHOP 1"), at("shop", 2_000, "SHOP 2"), at("shop", -1_000, "SHOP REFUND"), at("cafe", 700, "CAFE"), at(null, 900, "CHECK 12"), at("returned", -300, "RETURNED")];
    expect(monthSpending(rows, accounts, "2026-12", TODAY, null).merchants).toEqual([
      { merchantKey: "shop", name: "SHOP REFUND", cents: 6_000, count: 2 },
      { merchantKey: null, name: "CHECK 12", cents: 900, count: 1 },
      { merchantKey: "cafe", name: "CAFE", cents: 700, count: 1 },
    ]);
  });
});

describe("monthlyTotals", () => {
  it("gives each month's spending, income and groups, through today", () => {
    const pay = makeTx({ date: "2026-11-13", amountCents: -41_250, category: "INCOME" });
    expect(monthlyTotals([...txs, pay], accounts, ["2026-10", "2026-11", "2026-12"], TODAY)).toEqual([
      { month: "2026-10", spentCents: 20_000, incomeCents: 0, groups: { GROCERIES: 20_000 } },
      { month: "2026-11", spentCents: 39_000, incomeCents: 41_250, groups: { GROCERIES: 30_000, RESTAURANTS: 9_000 } },
      { month: "2026-12", spentCents: 18_000, incomeCents: 0, groups: { GROCERIES: 15_000, RESTAURANTS: 3_000 } },
    ]);
  });
});

describe("merchantHistory", () => {
  it("adds up everything ever spent there: net total, visits, average charge", () => {
    const rows = [
      food("2025-01-10", 20, "RESTAURANTS"),
      food("2026-11-10", 40, "RESTAURANTS"),
      food("2026-11-11", -10, "RESTAURANTS"),
      food("2026-12-10", 30, "RESTAURANTS"),
    ];
    expect(merchantHistory(rows, accounts)).toEqual({ totalCents: 8_000, count: 3, averageCents: 3_000, firstDate: "2025-01-10", lastDate: "2026-12-10" });
  });

  it("is null for a merchant with no spending", () => {
    expect(merchantHistory([makeTx({ amountCents: -500, category: "INCOME" })], accounts)).toBeNull();
  });
});
