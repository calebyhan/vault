import { describe, expect, it } from "vitest";
import { inferAccounts, normalizeV1, planImport, type PlaidTx, type V1Row } from "@/lib/import/v1";

// Synthetic v1 rows (v1 stored every amount as positive dollars, no card) and Plaid rows.
let id = 0;
const v1 = (o: Partial<V1Row>): V1Row => ({
  id: ++id,
  date: "2024-08-01",
  merchant: "Corner Cafe",
  amount: 12.5,
  category: "Dining",
  transaction_type: "purchase",
  raw_description: "CORNER CAFE #12",
  original_currency: "USD",
  usd_amount: 12.5,
  ...o,
});
const plaid = (o: Partial<PlaidTx>): PlaidTx => ({ accountId: "amex", date: "2025-01-10", amountCents: 1250, merchantKey: "corner cafe", ...o });

describe("normalizeV1", () => {
  it("turns purchases into money out and income into money in, in USD cents, with PFC categories", () => {
    const { txs } = normalizeV1([
      v1({ category: "Groceries", merchant: "Trader Joe's", raw_description: null, amount: 46.3, usd_amount: 46.3 }),
      v1({ category: "Other", transaction_type: "income", merchant: "Campus Payroll", amount: 388, usd_amount: 388 }),
      v1({ category: "Travel", original_currency: "SEK", amount: 250, usd_amount: 23.71 }),
    ]);
    expect(txs[0]).toMatchObject({
      amountCents: 4630,
      merchantName: "Trader Joe's",
      name: "Trader Joe's",
      merchantKey: "trader joes",
      pfcPrimary: "FOOD_AND_DRINK",
      pfcDetailed: "FOOD_AND_DRINK_GROCERIES",
      pfcConfidence: "MEDIUM",
    });
    expect(txs[1]).toMatchObject({ amountCents: -38_800, pfcPrimary: "INCOME", pfcConfidence: "MEDIUM" });
    expect(txs[2]).toMatchObject({ amountCents: 2371, pfcPrimary: "TRAVEL" }); // v1's USD amount, not the krona
  });

  it("maps every v1 category, leaving 'Other' purchases for AI categorization", () => {
    const map = (category: string) => normalizeV1([v1({ category })]).txs[0];
    expect(map("Dining")).toMatchObject({ pfcPrimary: "FOOD_AND_DRINK", pfcDetailed: "FOOD_AND_DRINK_RESTAURANT" });
    expect(map("Gas")).toMatchObject({ pfcPrimary: "TRANSPORTATION", pfcDetailed: "TRANSPORTATION_GAS" });
    expect(map("Transportation").pfcPrimary).toBe("TRANSPORTATION");
    expect(map("Entertainment").pfcPrimary).toBe("ENTERTAINMENT");
    expect(map("Shopping").pfcPrimary).toBe("GENERAL_MERCHANDISE");
    expect(map("Healthcare").pfcPrimary).toBe("MEDICAL");
    expect(map("Subscriptions").pfcPrimary).toBe("GENERAL_SERVICES");
    expect(map("Home & Garden").pfcPrimary).toBe("HOME_IMPROVEMENT");
    expect(map("Bills & Utilities").pfcPrimary).toBe("RENT_AND_UTILITIES");
    expect(map("Personal Care").pfcPrimary).toBe("PERSONAL_CARE");
    expect(map("Other")).toMatchObject({ pfcPrimary: null, pfcDetailed: null, pfcConfidence: "UNKNOWN" });
    expect(map("Something New")).toMatchObject({ pfcPrimary: null, pfcConfidence: "UNKNOWN" });
  });

  it("leaves out transfers (no direction), impossible dates and zero amounts, counting each", () => {
    const { txs, skipped } = normalizeV1([
      v1({ transaction_type: "transfer", category: "Other" }),
      v1({ date: "2001-02-20" }),
      v1({ date: "2024/08/01" }),
      v1({ amount: 0, usd_amount: 0 }),
      v1({}),
    ]);
    expect(txs).toHaveLength(1);
    expect(skipped).toEqual({ transfers: 1, badDates: 2, zero: 1 });
  });
});

describe("inferAccounts", () => {
  it("matches v1 rows in Plaid's range by amount, a date within 3 days and a similar merchant", () => {
    const { txs } = normalizeV1([
      v1({ date: "2025-01-11", merchant: "Corner Cafe" }), // matches amex, a day off
      v1({ date: "2025-02-01", merchant: "Trader Joes", category: "Groceries", amount: 46.3, usd_amount: 46.3 }), // freedom
      v1({ date: "2025-03-01", merchant: "Nowhere", amount: 9.99, usd_amount: 9.99 }), // no match
      v1({ date: "2024-08-01" }), // before Plaid's range: not part of the overlap
    ]);
    const result = inferAccounts(txs, [
      plaid({}),
      plaid({ accountId: "freedom", date: "2025-02-02", amountCents: 4630, merchantKey: "trader joe s" }),
      plaid({ accountId: "checking", date: "2025-03-01", amountCents: 999, merchantKey: "something else entirely" }),
    ]);
    expect(result.overlap).toBe(3);
    expect(result.matched).toBe(2);
    expect(result.byMerchant).toEqual(new Map([["corner cafe", "amex"], ["trader joes", "freedom"]]));
  });

  it("uses each Plaid row once, nearest date first", () => {
    const { txs } = normalizeV1([v1({ date: "2025-01-12" }), v1({ date: "2025-01-11" })]);
    const result = inferAccounts(txs, [plaid({ date: "2025-01-10" })]);
    expect(result).toMatchObject({ overlap: 2, matched: 1 });
  });

  it("names a dominant account only with enough matches and a clear majority", () => {
    const many = (n: number, account: string, start: number) =>
      Array.from({ length: n }, (_, i) => {
        const date = new Date(Date.UTC(2025, 0, start + i * 3)).toISOString().slice(0, 10);
        return { v: v1({ date, amount: 10 + i, usd_amount: 10 + i }), p: plaid({ accountId: account, date, amountCents: (10 + i) * 100 }) };
      });
    const mostlyAmex = [...many(9, "amex", 1), ...many(3, "freedom", 40)];
    const r1 = inferAccounts(normalizeV1(mostlyAmex.map((m) => m.v)).txs, mostlyAmex.map((m) => m.p));
    expect(r1.dominant).toEqual({ accountId: "amex", share: 0.75 });

    const split = [...many(6, "amex", 1), ...many(6, "freedom", 40)];
    expect(inferAccounts(normalizeV1(split.map((m) => m.v)).txs, split.map((m) => m.p)).dominant).toBeNull();

    const few = many(5, "amex", 1);
    expect(inferAccounts(normalizeV1(few.map((m) => m.v)).txs, few.map((m) => m.p)).dominant).toBeNull();
  });
});

describe("planImport", () => {
  const overlap = Array.from({ length: 12 }, (_, i) => {
    const date = new Date(Date.UTC(2025, 1, 1 + i * 2)).toISOString().slice(0, 10);
    return { v: v1({ date, amount: 20 + i, usd_amount: 20 + i, merchant: i < 2 ? "Bookstore" : "Corner Cafe" }), p: plaid({ accountId: i < 2 ? "freedom" : "amex", date, amountCents: (20 + i) * 100, merchantKey: i < 2 ? "bookstore" : "corner cafe" }) };
  });
  const plaidRows = [...overlap.map((o) => o.p), plaid({ accountId: "freedom", date: "2025-01-05", amountCents: 1, merchantKey: "x" })];

  it("imports only rows older than their account's earliest Plaid transaction, by merchant, else the dominant account", () => {
    const older = [
      v1({ date: "2024-09-01", merchant: "Bookstore" }), // freedom by merchant; before freedom's Jan 5
      v1({ date: "2025-01-20", merchant: "Bookstore" }), // freedom, but after Jan 5: Plaid has it
      v1({ date: "2024-10-01", merchant: "Brand New Place" }), // dominant: amex (10 of 12)
      v1({ date: "2025-01-31", merchant: "Corner Cafe" }), // amex's Plaid history starts Feb 5: imported
    ];
    const { rows, summary } = planImport(normalizeV1([...older, ...overlap.map((o) => o.v)]).txs, plaidRows);
    expect(rows.map((r) => [r.date, r.accountId])).toEqual([
      ["2024-09-01", "freedom"],
      ["2024-10-01", "amex"],
      ["2025-01-31", "amex"],
    ]);
    // Overlap: every v1 row from Jan 5 (the earliest Plaid date) on.
    expect(summary).toMatchObject({ imported: 3, alreadyInPlaid: 13, unassigned: 0, matched: 12, overlap: 14 });
    expect(summary.byAccount).toEqual(
      new Map([
        ["freedom", { count: 1, from: "2024-09-01", to: "2024-09-01" }],
        ["amex", { count: 2, from: "2024-10-01", to: "2025-01-31" }],
      ])
    );
  });

  it("skips rows it can't place rather than guess", () => {
    const { rows, summary } = planImport(normalizeV1([v1({ date: "2024-09-01", merchant: "Brand New Place" })]).txs, [plaid({})]);
    expect(rows).toEqual([]);
    expect(summary).toMatchObject({ imported: 0, unassigned: 1 });
  });

  it("imports nothing without any Plaid history to compare against", () => {
    expect(planImport(normalizeV1([v1({})]).txs, []).summary).toMatchObject({ imported: 0, unassigned: 1 });
  });
});
