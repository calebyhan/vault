// Data export (plan: Security → Data portability), after axis's data-portability.ts: a fixed table
// list with an allowlist of columns per table, as JSON (everything) or CSV (the ledger). Plaid items
// are never exported: an encrypted access token, a sync cursor or a lease has no place in a file.
// Push subscriptions stay out too. Accounts carry their institution's name instead of an item id.

export const EXPORT_SCHEMA_VERSION = 1;

type Row = Record<string, unknown>;

const COLUMNS = {
  accounts: ["id", "institution", "name", "official_name", "display_name", "mask", "type", "subtype", "current_balance", "available_balance", "credit_limit", "iso_currency_code", "hidden", "is_spending_cash", "updated_at"],
  transactions: [
    "id", "account_id", "plaid_transaction_id", "pending_transaction_id", "pending", "date", "authorized_date", "amount", "merchant_name", "name",
    "merchant_key", "pfc_primary", "pfc_detailed", "pfc_confidence", "category_override", "effective_category", "category_source", "note",
    "income_override", "spending_override", "refund_expected_by", "source", "created_at",
  ],
  balance_snapshots: ["account_id", "snapshot_date", "current_balance", "available_balance"],
  liabilities: ["account_id", "last_statement_balance", "last_statement_issue_date", "minimum_payment_amount", "next_payment_due_date", "last_payment_amount", "last_payment_date", "is_overdue", "aprs", "updated_at"],
  recurring_streams: [
    "id", "account_id", "direction", "merchant_name", "description", "frequency", "average_amount", "last_amount", "last_date", "predicted_next_date",
    "status", "is_active", "pfc_primary", "plaid_transaction_ids", "user_status", "updated_at",
  ],
  holdings: ["account_id", "plaid_security_id", "quantity", "cost_basis", "institution_value"],
  securities: ["plaid_security_id", "ticker", "name", "type", "close_price", "close_price_as_of"],
  merchant_rules: ["merchant_key", "category"],
  counterparty_aliases: ["merchant_key", "alias"],
  alerts: ["id", "type", "dedupe_key", "payload", "created_at", "pushed_at", "dismissed_at"],
  ai_recaps: ["week_start", "status", "body", "source", "model", "prompt_version", "facts", "regenerations", "created_at"],
  settings: ["safe_to_spend_buffer", "next_income_date", "bills_horizon_days", "large_charge_amount", "large_charge_median_multiple", "utilization_alert_pct", "quiet_hours_start", "quiet_hours_end", "time_zone"],
  notification_preferences: [
    "enabled", "statement_due_enabled", "high_utilization_enabled", "price_increase_enabled", "large_charge_enabled", "possible_duplicate_enabled", "refund_overdue_enabled",
    "connection_broken_enabled", "consent_expiring_enabled", "snapshot_missed_enabled", "weekly_recap_enabled", "timezone", "created_at", "updated_at",
  ],
  merchant_ai_categories: ["merchant_key", "category", "model", "created_at"],
} as const;

export type ExportTable = keyof typeof COLUMNS;
export const EXPORT_TABLES = Object.keys(COLUMNS) as ExportTable[];

/** Rows as read from the database; `institutions` are plaid_items rows used only for their names. */
export type ExportInput = Record<ExportTable, Row[]> & { institutions: Row[] };

export type VaultExport = { schema_version: number; exported_at: string; tables: Record<ExportTable, Row[]> };

function pick(row: Row, columns: readonly string[]): Row {
  return Object.fromEntries(columns.filter((c) => Object.hasOwn(row, c)).map((c) => [c, row[c]]));
}

export function buildExport(input: ExportInput, exportedAt: Date): VaultExport {
  const institution = new Map(input.institutions.map((i) => [String(i.id), i.institution_name]));
  const rows = (table: ExportTable): Row[] =>
    table === "accounts" ? input.accounts.map((a) => ({ ...a, institution: institution.get(String(a.item_id)) ?? null })) : input[table];
  return {
    schema_version: EXPORT_SCHEMA_VERSION,
    exported_at: exportedAt.toISOString(),
    tables: Object.fromEntries(EXPORT_TABLES.map((t) => [t, rows(t).map((r) => pick(r, COLUMNS[t]))])) as Record<ExportTable, Row[]>,
  };
}

const CSV_HEADER = [
  "Date",
  "Authorized date",
  "Account",
  "Merchant",
  "Description",
  "Amount (positive = money out)",
  "Pending",
  "Category",
  "Category source",
  "Note",
  "Counts as income",
  "Counts as spending",
];

/** One CSV cell. Text a spreadsheet would run as a formula gets a leading ' (numbers are left alone). */
function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The ledger as CSV (RFC 4180 line endings), from v_transactions rows. */
export function transactionsCsv(rows: Row[], accountLabels: Map<string, string>): string {
  const lines = rows.map((r) =>
    [
      r.date,
      r.authorized_date,
      accountLabels.get(String(r.account_id)) ?? r.account_id,
      r.merchant_name,
      r.name,
      r.amount,
      r.pending,
      r.effective_category,
      r.category_source,
      r.note,
      r.income_override,
      r.spending_override,
    ]
      .map(cell)
      .join(",")
  );
  return [CSV_HEADER.join(","), ...lines].join("\r\n") + "\r\n";
}
