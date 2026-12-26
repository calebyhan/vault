import type { SupabaseClient } from "@supabase/supabase-js";
import { spentOn } from "@/lib/finance/day";
import { refundAlerts, refundStatuses, type RefundStatus, type TrackedCharge } from "@/lib/finance/refunds";
import type { FinAccount } from "@/lib/finance/types";
import { safeTimeZone, zonedDateKey } from "@/lib/time-zone";
import { fetchAll, toTx, TX_COLUMNS } from "./finance";
import { loadAccounts } from "./live-accounts";

export type Refunds = { tracked: TrackedCharge[]; statuses: Map<string, RefundStatus> };

/**
 * Every charge I'm expecting a refund for, and where each stands. Its own small queries rather than
 * loadFinance's window: a charge can be older than that. Ids are database ids.
 */
export async function loadRefunds(db: SupabaseClient, userId: string, accounts: FinAccount[], today: string): Promise<Refunds> {
  const ids = accounts.filter((a) => a.type !== "investment").map((a) => a.id);
  if (ids.length === 0) return { tracked: [], statuses: new Map() };
  const rows = await fetchAll("tracked refunds", (a, b) =>
    db
      .from("v_transactions")
      .select(`${TX_COLUMNS}, refund_expected_by`)
      .eq("user_id", userId)
      .in("account_id", ids)
      .not("refund_expected_by", "is", null)
      .gt("amount", 0)
      .order("spent_on")
      .order("id")
      .range(a, b)
  );
  const tracked = rows.map((r) => ({
    tx: toTx(r, "db"),
    expectedBy: String(r.refund_expected_by),
    alertId: String(r.pending_transaction_id ?? r.plaid_transaction_id ?? r.id),
  }));
  if (tracked.length === 0) return { tracked, statuses: new Map() };

  const inflows = await fetchAll("refund credits", (a, b) =>
    db
      .from("v_transactions")
      .select(TX_COLUMNS)
      .eq("user_id", userId)
      .in("account_id", ids)
      .lt("amount", 0)
      .gte("spent_on", spentOn(tracked[0].tx))
      .order("spent_on")
      .order("id")
      .range(a, b)
  );
  return { tracked, statuses: refundStatuses(tracked, inflows.map((r) => toTx(r, "db")), today) };
}

/** The same, for a caller with no accounts or calendar of its own. */
export async function loadRefundsNow(db: SupabaseClient, userId: string, now: Date): Promise<Refunds & { today: string }> {
  const [settings, accounts] = await Promise.all([db.from("settings").select("time_zone").eq("user_id", userId).maybeSingle(), loadAccounts(db, userId)]);
  if (settings.error) throw new Error(`Couldn't load the time zone: ${settings.error.message}`);
  const today = zonedDateKey(now, safeTimeZone(settings.data?.time_zone as string | undefined, "America/New_York"));
  return { today, ...(await loadRefunds(db, userId, accounts, today)) };
}

/** Clears nudges that no longer hold: the refund came, I stopped waiting, or I gave it longer. */
export async function settleRefundAlerts(db: SupabaseClient, userId: string, { tracked, statuses }: Refunds, today: string, now: Date): Promise<void> {
  const { data, error } = await db.from("alerts").select("id, dedupe_key").eq("user_id", userId).eq("type", "refund_overdue").is("dismissed_at", null);
  if (error) throw new Error(`Couldn't load refund alerts: ${error.message}`);
  const due = new Set(refundAlerts(tracked, statuses, today).map((a) => a.dedupeKey));
  const settled = (data ?? []).filter((a) => !due.has(String(a.dedupe_key))).map((a) => a.id);
  if (settled.length === 0) return;
  const update = await db.from("alerts").update({ dismissed_at: now.toISOString() }).in("id", settled);
  if (update.error) throw new Error(`Couldn't clear refund alerts: ${update.error.message}`);
}
