import type { SupabaseClient } from "@supabase/supabase-js";
import { toCents } from "@/lib/finance/money";
import type { AccountType, FinAccount, FinLiability, FinSettings, FinStream, FinTx, Frequency } from "@/lib/finance/types";
import { DEFAULT_SETTINGS } from "@/lib/finance/types";
import { addDateKeyDays, safeTimeZone, zonedDateKey } from "@/lib/time-zone";

// The query boundary for lib/finance (plan: Architecture): rows come out of Supabase here and are
// converted once, numeric → integer cents. Works with the user's own client (RLS) or the admin
// client (the notifications tick); both filter by user_id explicitly.

/** Long enough for the 8-week baselines, the alert windows and a little slack. */
const TX_WINDOW_DAYS = 120;
const PAGE = 1000;

export type FinItem = {
  id: string;
  institution: string;
  status: "ok" | "needs_repair" | "revoked";
  products: string[];
  historicalUpdateComplete: boolean;
  lastSyncedAt: string | null;
  errorCode: string | null;
  newAccountsAvailable: boolean;
  /** The Item's consent expiry (plan: M5); null when the bank has none. */
  consentExpiresAt: string | null;
};

export type FinanceData = {
  items: FinItem[];
  accounts: FinAccount[];
  txs: FinTx[];
  streams: FinStream[];
  liabilities: FinLiability[];
  settings: FinSettings;
  /** Every alert-related setting the tick needs, beyond lib/finance's own. */
  quietHours: { start: string; end: string; timeZone: string };
};

const ACCOUNT_TYPES = new Set<AccountType>(["depository", "credit", "loan", "investment"]);
const FREQUENCIES = new Set<Frequency>(["WEEKLY", "BIWEEKLY", "SEMI_MONTHLY", "MONTHLY", "ANNUALLY"]);
export const TX_COLUMNS =
  "id, plaid_transaction_id, pending_transaction_id, account_id, date, authorized_date, amount, pending, name, merchant_name, merchant_key, effective_category, spending_group, spent_on, income_override, spending_override, created_at";

export type Row = Record<string, unknown>;
type Query = PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;

function must<T>(what: string, result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(`loadFinance: ${what} failed: ${result.error.message}`);
  return result.data as T;
}

/** PostgREST caps a response at 1000 rows; page until a short page comes back. */
export async function fetchAll(what: string, page: (from: number, to: number) => Query): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const batch = must(what, await page(from, from + PAGE - 1));
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
}

const cents = (v: unknown) => toCents(v as number | string | null);
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

/** Plaid ids by default (they tie rows to streams and pending→posted); Activity edits by database id. */
export function toTx(r: Row, idFrom: "plaid" | "db" = "plaid"): FinTx {
  return {
    id: idFrom === "db" ? String(r.id) : String(r.plaid_transaction_id ?? r.id),
    accountId: String(r.account_id),
    date: String(r.date),
    authorizedDate: str(r.authorized_date),
    amountCents: cents(r.amount) ?? 0,
    pending: Boolean(r.pending),
    pendingTransactionId: str(r.pending_transaction_id),
    name: str(r.name),
    merchantName: str(r.merchant_name),
    merchantKey: str(r.merchant_key),
    category: str(r.effective_category),
    spendingGroup: str(r.spending_group) ?? "UNCATEGORIZED",
    incomeOverride: (r.income_override as boolean | null) ?? null,
    spendingOverride: (r.spending_override as boolean | null) ?? null,
    createdAt: String(r.created_at),
  };
}

export async function loadFinance(db: SupabaseClient, userId: string, now: Date): Promise<FinanceData> {
  const settingsRow = must(
    "settings",
    await db
      .from("settings")
      .select(
        "safe_to_spend_buffer, next_income_date, bills_horizon_days, large_charge_amount, large_charge_median_multiple, utilization_alert_pct, quiet_hours_start, quiet_hours_end, time_zone"
      )
      .eq("user_id", userId)
      .maybeSingle()
  ) as Row | null;
  const timeZone = safeTimeZone(str(settingsRow?.time_zone), DEFAULT_SETTINGS.timeZone);
  const settings: FinSettings = settingsRow
    ? {
        bufferCents: cents(settingsRow.safe_to_spend_buffer) ?? DEFAULT_SETTINGS.bufferCents,
        nextIncomeDate: str(settingsRow.next_income_date),
        billsHorizonDays: Number(settingsRow.bills_horizon_days),
        largeChargeCents: cents(settingsRow.large_charge_amount) ?? DEFAULT_SETTINGS.largeChargeCents,
        largeChargeMedianMultiple: Number(settingsRow.large_charge_median_multiple),
        utilizationAlertPct: Number(settingsRow.utilization_alert_pct),
        timeZone,
      }
    : { ...DEFAULT_SETTINGS };
  const quietHours = {
    start: str(settingsRow?.quiet_hours_start)?.slice(0, 5) ?? "22:00",
    end: str(settingsRow?.quiet_hours_end)?.slice(0, 5) ?? "08:00",
    timeZone,
  };

  const itemRows = must(
    "items",
    await db
      .from("plaid_items")
      .select("id, institution_name, status, products, historical_update_complete, last_synced_at, error_code, new_accounts_available, consent_expires_at")
      .eq("user_id", userId)
      .order("created_at")
  ) as Row[];
  const items: FinItem[] = itemRows.map((r) => ({
    id: String(r.id),
    institution: String(r.institution_name),
    status: r.status as FinItem["status"],
    products: (r.products as string[]) ?? [],
    historicalUpdateComplete: Boolean(r.historical_update_complete),
    lastSyncedAt: str(r.last_synced_at),
    errorCode: str(r.error_code),
    newAccountsAvailable: Boolean(r.new_accounts_available),
    consentExpiresAt: str(r.consent_expires_at),
  }));
  const liveItems = new Map(items.filter((i) => i.status !== "revoked").map((i) => [i.id, i]));

  const accountRows = must(
    "accounts",
    await db
      .from("accounts")
      .select("id, item_id, name, display_name, mask, type, subtype, current_balance, available_balance, credit_limit, hidden, is_spending_cash")
      .eq("user_id", userId)
  ) as Row[];
  const accounts: FinAccount[] = accountRows
    .filter((r) => liveItems.has(String(r.item_id)))
    .map((r) => ({
      id: String(r.id),
      itemId: String(r.item_id),
      institution: liveItems.get(String(r.item_id))!.institution,
      name: String(r.display_name ?? r.name ?? "Account"),
      mask: str(r.mask),
      type: ACCOUNT_TYPES.has(r.type as AccountType) ? (r.type as AccountType) : "other",
      subtype: str(r.subtype),
      currentCents: cents(r.current_balance),
      availableCents: cents(r.available_balance),
      limitCents: cents(r.credit_limit),
      hidden: Boolean(r.hidden),
      isSpendingCash: Boolean(r.is_spending_cash),
    }));
  const accountIds = new Set(accounts.map((a) => a.id));

  const streamRows = must(
    "streams",
    await db
      .from("recurring_streams")
      .select(
        "id, account_id, direction, merchant_name, description, frequency, average_amount, last_amount, last_date, predicted_next_date, is_active, pfc_primary, plaid_transaction_ids, user_status"
      )
      .eq("user_id", userId)
  ) as Row[];
  const streams: FinStream[] = streamRows
    .filter((r) => r.account_id === null || accountIds.has(String(r.account_id)))
    .map((r) => ({
      id: String(r.id),
      accountId: str(r.account_id),
      direction: r.direction === "inflow" ? "inflow" : "outflow",
      merchantName: str(r.merchant_name),
      description: str(r.description),
      frequency: FREQUENCIES.has(r.frequency as Frequency) ? (r.frequency as Frequency) : "UNKNOWN",
      averageCents: cents(r.average_amount),
      lastCents: cents(r.last_amount),
      lastDate: str(r.last_date),
      predictedNextDate: str(r.predicted_next_date),
      isActive: Boolean(r.is_active),
      pfcPrimary: str(r.pfc_primary),
      transactionIds: (r.plaid_transaction_ids as string[] | null) ?? [],
      userStatus: (r.user_status as FinStream["userStatus"]) ?? null,
    }));

  const from = addDateKeyDays(zonedDateKey(now, timeZone), -TX_WINDOW_DAYS);
  const recent = await fetchAll("transactions", (a, b) =>
    db.from("v_transactions").select(TX_COLUMNS).eq("user_id", userId).gte("date", from).order("date").order("id").range(a, b)
  );
  // A stream's older charges (an annual subscription's last price) can fall outside the window.
  const loaded = new Set(recent.map((r) => String(r.plaid_transaction_id ?? r.id)));
  const missing = [...new Set(streams.flatMap((s) => s.transactionIds))].filter((id) => !loaded.has(id));
  const chunks = Array.from({ length: Math.ceil(missing.length / 200) }, (_, i) => missing.slice(i * 200, i * 200 + 200));
  const older = (
    await Promise.all(
      chunks.map(async (ids) =>
        must("stream charges", await db.from("v_transactions").select(TX_COLUMNS).eq("user_id", userId).in("plaid_transaction_id", ids)) as Row[]
      )
    )
  ).flat();
  const txs = [...recent, ...older].filter((r) => accountIds.has(String(r.account_id))).map((r) => toTx(r));

  const liabilityRows = must(
    "liabilities",
    await db
      .from("liabilities")
      .select(
        "account_id, last_statement_balance, last_statement_issue_date, minimum_payment_amount, next_payment_due_date, last_payment_amount, last_payment_date, is_overdue"
      )
      .eq("user_id", userId)
  ) as Row[];
  const liabilities: FinLiability[] = liabilityRows
    .filter((r) => accountIds.has(String(r.account_id)))
    .map((r) => ({
      accountId: String(r.account_id),
      lastStatementBalanceCents: cents(r.last_statement_balance),
      lastStatementIssueDate: str(r.last_statement_issue_date),
      minimumPaymentCents: cents(r.minimum_payment_amount),
      nextPaymentDueDate: str(r.next_payment_due_date),
      lastPaymentCents: cents(r.last_payment_amount),
      lastPaymentDate: str(r.last_payment_date),
      isOverdue: (r.is_overdue as boolean | null) ?? null,
    }));

  return { items, accounts, txs, streams, liabilities, settings, quietHours };
}
