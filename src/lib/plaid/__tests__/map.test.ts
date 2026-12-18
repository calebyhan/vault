import { describe, expect, it } from "vitest";
import { toApplyRow } from "../map";

const base = {
  transaction_id: "tx-1",
  account_id: "acct-1",
  pending: false,
  pending_transaction_id: null,
  date: "2026-12-16",
  authorized_date: "2026-12-15",
  amount: 46.3,
  iso_currency_code: "USD",
  name: "TRADER JOE S #552 QPS",
  merchant_name: "Trader Joe's",
  personal_finance_category: { primary: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_GROCERIES", confidence_level: "VERY_HIGH" },
  location: { address: null, city: "Chapel Hill", region: "NC", postal_code: null, country: "US", lat: 35.9, lon: -79.05, store_number: "552" },
};

describe("toApplyRow", () => {
  it("maps a Plaid transaction to the apply_transactions_sync row shape", () => {
    expect(toApplyRow(base as never)).toEqual({
      plaid_transaction_id: "tx-1",
      plaid_account_id: "acct-1",
      pending_transaction_id: null,
      pending: false,
      date: "2026-12-16",
      authorized_date: "2026-12-15",
      amount: 46.3,
      merchant_name: "Trader Joe's",
      name: "TRADER JOE S #552 QPS",
      merchant_key: "trader joes",
      pfc_primary: "FOOD_AND_DRINK",
      pfc_detailed: "FOOD_AND_DRINK_GROCERIES",
      pfc_confidence: "VERY_HIGH",
      location: { city: "Chapel Hill", region: "NC", country: "US", lat: 35.9, lon: -79.05 },
    });
  });

  it("falls back to the raw name for the merchant key, and tolerates missing optional fields", () => {
    const row = toApplyRow({
      ...base,
      merchant_name: null,
      authorized_date: undefined,
      personal_finance_category: null,
      location: { address: null, city: null, region: null, postal_code: null, country: null, lat: null, lon: null, store_number: null },
    } as never);
    expect(row.merchant_key).toBe("trader joe s qps");
    expect(row.authorized_date).toBeNull();
    expect(row.pfc_primary).toBeNull();
    expect(row.location).toBeNull();
  });

  it("keeps the amount exactly as Plaid sent it (cents survive JSON)", () => {
    const row = toApplyRow({ ...base, amount: 0.1 + 0.2 === 0.3 ? 0.3 : 12.99 } as never);
    expect(JSON.stringify(row.amount)).toBe("12.99");
  });
});
