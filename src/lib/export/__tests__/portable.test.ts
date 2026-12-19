import { describe, expect, it } from "vitest";
import { buildExport, EXPORT_TABLES, transactionsCsv, type ExportInput } from "@/lib/export/portable";

function input(overrides: Partial<ExportInput> = {}): ExportInput {
  return {
    institutions: [{ id: "item-1", institution_name: "Chase", access_token_enc: "\\x0102", transactions_cursor: "c" }],
    accounts: [{ id: "a1", item_id: "item-1", name: "Checking", display_name: null, mask: "2210", type: "depository", current_balance: 1904.12, secret_column: "x" }],
    transactions: [
      {
        id: "t1",
        account_id: "a1",
        date: "2026-12-16",
        authorized_date: "2026-12-15",
        amount: 14.85,
        pending: false,
        name: "CHIPOTLE 1234",
        merchant_name: "Chipotle",
        merchant_key: "chipotle",
        effective_category: "FOOD_AND_DRINK",
        category_source: "bank",
        note: null,
        location: { city: "x" },
      },
    ],
    balance_snapshots: [],
    liabilities: [],
    recurring_streams: [],
    holdings: [],
    securities: [],
    merchant_rules: [],
    counterparty_aliases: [],
    alerts: [],
    ai_recaps: [],
    settings: [],
    notification_preferences: [],
    merchant_ai_categories: [],
    ...overrides,
  };
}

describe("buildExport", () => {
  const out = buildExport(input(), new Date("2026-12-19T12:00:00Z"));

  it("is versioned and dated", () => {
    expect(out.schema_version).toBe(1);
    expect(out.exported_at).toBe("2026-12-19T12:00:00.000Z");
  });

  it("never includes Plaid items, their tokens or cursors; accounts carry the institution name instead", () => {
    expect(EXPORT_TABLES).not.toContain("plaid_items");
    expect(EXPORT_TABLES).not.toContain("push_subscriptions");
    expect(JSON.stringify(out)).not.toMatch(/access_token|cursor|\\\\x0102/);
    expect(out.tables.accounts).toEqual([
      { id: "a1", institution: "Chase", name: "Checking", display_name: null, mask: "2210", type: "depository", current_balance: 1904.12 },
    ]);
  });

  it("keeps only each table's listed columns", () => {
    expect(out.tables.transactions[0]).not.toHaveProperty("location");
    expect(out.tables.transactions[0]).toMatchObject({ id: "t1", amount: 14.85, effective_category: "FOOD_AND_DRINK", category_source: "bank" });
  });
});

describe("transactionsCsv", () => {
  const accounts = new Map([["a1", "Chase Checking 2210"]]);
  const row = (o: Record<string, unknown>) => ({ ...input().transactions[0], ...o });

  it("is a ledger with a plain header, the account by name and Plaid's sign spelled out", () => {
    const [header, line] = transactionsCsv([row({})], accounts).trimEnd().split("\r\n");
    expect(header).toBe("Date,Authorized date,Account,Merchant,Description,Amount (positive = money out),Pending,Category,Category source,Note,Counts as income,Counts as spending");
    expect(line).toBe("2026-12-16,2026-12-15,Chase Checking 2210,Chipotle,CHIPOTLE 1234,14.85,false,FOOD_AND_DRINK,bank,,,");
  });

  it("quotes commas, quotes and newlines", () => {
    const line = transactionsCsv([row({ note: 'split with "Sam", paid back\nlater' })], accounts).trimEnd().split("\r\n").slice(1).join("\r\n");
    expect(line).toContain('"split with ""Sam"", paid back\nlater"');
  });

  it("defuses text a spreadsheet would run as a formula, but leaves negative amounts alone", () => {
    const line = transactionsCsv([row({ note: "=HYPERLINK(\"x\")", merchant_name: "+1 Shop", amount: -25.99 })], accounts).trimEnd().split("\r\n")[1];
    expect(line).toContain(`'+1 Shop`);
    expect(line).toContain(`"'=HYPERLINK(""x"")"`);
    expect(line).toContain(",-25.99,");
  });

  it("names an account it doesn't know by its id", () => {
    expect(transactionsCsv([row({ account_id: "zz" })], accounts)).toContain(",zz,");
  });
});
