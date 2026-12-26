import type { SupabaseClient } from "@supabase/supabase-js";
import { addMonths, monthEnd, monthOf } from "@/lib/months";
import { addDateKeyDays, safeTimeZone, zonedDateKey } from "@/lib/time-zone";
import { buildMerchant, buildSpending, trendWindow, type MerchantView, type SpendingView } from "@/lib/views/spending";
import { fetchAll, toTx, TX_COLUMNS } from "./finance";
import { loadAccounts } from "./live-accounts";

// Spending tab data (plan: Spending), read with the user's own client (RLS). Rows are summed in
// TypeScript, not SQL: what counts as spending is lib/finance's shared rule, and own-transfer
// matching needs the rows. A year of one person's charges is a couple of pages.

/** Own transfers match within 3 days, so the window reaches that far past its first month. */
const TRANSFER_SLACK_DAYS = 3;
const USUAL_MONTHS = 6;

async function loadContext(db: SupabaseClient, userId: string, now: Date) {
  const [settings, aliases, accounts] = await Promise.all([
    db.from("settings").select("time_zone").eq("user_id", userId).maybeSingle(),
    db.from("counterparty_aliases").select("merchant_key, alias").eq("user_id", userId),
    loadAccounts(db, userId),
  ]);
  const error = settings.error ?? aliases.error;
  if (error) throw new Error(`Couldn't load spending: ${error.message}`);
  return {
    accounts,
    accountIds: accounts.map((a) => a.id),
    aliases: new Map((aliases.data ?? []).map((a) => [String(a.merchant_key), String(a.alias)])),
    today: zonedDateKey(now, safeTimeZone(settings.data?.time_zone as string | undefined, "America/New_York")),
  };
}

/** The first day with a transaction; `source` narrows it to the bank connections. */
async function firstDay(db: SupabaseClient, userId: string, accountIds: string[], source?: "plaid"): Promise<string | null> {
  let query = db.from("v_transactions").select("spent_on").eq("user_id", userId).in("account_id", accountIds);
  if (source) query = query.eq("source", source);
  const { data, error } = await query.order("spent_on").limit(1);
  if (error) throw new Error(`Couldn't load the start of history: ${error.message}`);
  return data?.[0] ? String(data[0].spent_on) : null;
}

/** `asked`: the month in the URL; out of range (or null) lands on the nearest month there is. */
export async function getSpendingView(db: SupabaseClient, userId: string, asked: string | null, now: Date): Promise<SpendingView | null> {
  const { accounts, accountIds, aliases, today } = await loadContext(db, userId, now);
  if (accountIds.length === 0) return null;
  const [first, historyStart] = await Promise.all([firstDay(db, userId, accountIds), firstDay(db, userId, accountIds, "plaid")]);
  if (!first) return null;

  const firstMonth = monthOf(first);
  const month = [firstMonth, asked ?? monthOf(today), monthOf(today)].sort()[1];
  const window = trendWindow(month, today);
  const from = addDateKeyDays(`${[window[0], addMonths(month, -USUAL_MONTHS)].sort()[0]}-01`, -TRANSFER_SLACK_DAYS);
  const to = addDateKeyDays(monthEnd(window.at(-1)!), TRANSFER_SLACK_DAYS);
  const rows = await fetchAll("spending", (a, b) =>
    db
      .from("v_transactions")
      .select(TX_COLUMNS)
      .eq("user_id", userId)
      .in("account_id", accountIds)
      .gte("spent_on", from)
      .lte("spent_on", to)
      .order("spent_on")
      .order("id")
      .range(a, b)
  );
  return buildSpending({ txs: rows.map((r) => toTx(r, "db")), accounts, aliases, month, today, firstMonth, historyStart });
}

export async function getMerchantView(db: SupabaseClient, userId: string, merchantKey: string, now: Date): Promise<MerchantView | null> {
  const { accounts, accountIds, aliases, today } = await loadContext(db, userId, now);
  if (accountIds.length === 0) return null;
  const rows = await fetchAll("merchant", (a, b) =>
    db
      .from("v_transactions")
      .select(TX_COLUMNS)
      .eq("user_id", userId)
      .in("account_id", accountIds)
      .eq("merchant_key", merchantKey)
      .order("spent_on")
      .order("id")
      .range(a, b)
  );
  return buildMerchant({ txs: rows.map((r) => toTx(r, "db")), accounts, aliases, merchantKey, today });
}
