import type { SupabaseClient } from "@supabase/supabase-js";
import { displayBalanceCents } from "@/lib/finance/accounts";
import { toCents } from "@/lib/finance/money";
import type { SnapshotPoint } from "@/lib/finance/net-worth";
import { addDateKeyDays, safeTimeZone, zonedDateKey } from "@/lib/time-zone";
import { buildAccountsFinance, type AccountsFinance } from "@/lib/views/accounts-finance";
import { loadFinance } from "./finance";
import { syncedLabel } from "@/lib/format/synced";
import { slotDecision, type SlotDecision } from "@/lib/plaid/item-guard";

// Accounts tab data, read with the user's own client: RLS scopes every row, and plaid_items
// exposes only its non-secret columns.

type ItemRow = {
  id: string;
  institution_name: string;
  products: string[];
  status: "ok" | "needs_repair" | "revoked";
  historical_update_complete: boolean;
  new_accounts_available: boolean;
  last_synced_at: string | null;
};

type AccountRow = {
  id: string;
  item_id: string;
  name: string | null;
  display_name: string | null;
  mask: string | null;
  type: string | null;
  current_balance: number | null;
  available_balance: number | null;
  hidden: boolean;
  is_spending_cash: boolean;
};

export type Banner = { key: string; itemId: string; institution: string; text: string; action: "repair" | "add" | null };

export type AccountsView = {
  slot: SlotDecision;
  banners: Banner[];
  institutions: {
    id: string;
    name: string;
    needsRepair: boolean;
    syncState: string;
    accounts: { id: string; label: string; balanceCents: number | null; spendingCash: boolean }[];
    hiddenCount: number;
  }[];
};

export async function getAccountsView(supabase: SupabaseClient, nowMs: number): Promise<AccountsView> {
  const [items, accounts, settings] = await Promise.all([
    supabase
      .from("plaid_items")
      .select("id, institution_name, products, status, historical_update_complete, new_accounts_available, last_synced_at")
      .order("created_at"),
    supabase
      .from("accounts")
      .select("id, item_id, name, display_name, mask, type, current_balance, available_balance, hidden, is_spending_cash")
      .order("name"),
    supabase.from("settings").select("time_zone").maybeSingle(),
  ]);
  if (items.error) throw new Error(`load connections failed: ${items.error.message}`);
  if (accounts.error) throw new Error(`load accounts failed: ${accounts.error.message}`);

  const allItems = (items.data ?? []) as ItemRow[];
  const live = allItems.filter((item) => item.status !== "revoked");
  const timeZone = (settings.data?.time_zone as string | undefined) ?? "America/New_York";

  const byItem = new Map<string, AccountRow[]>();
  for (const account of (accounts.data ?? []) as AccountRow[]) {
    byItem.set(account.item_id, [...(byItem.get(account.item_id) ?? []), account]);
  }

  const banners: Banner[] = live.flatMap((item) => {
    const list: Banner[] = [];
    const base = { itemId: item.id, institution: item.institution_name };
    if (item.status === "needs_repair") {
      list.push({ ...base, key: `${item.id}-repair`, text: `${item.institution_name} needs reconnecting.`, action: "repair" });
    }
    if (item.new_accounts_available) {
      list.push({ ...base, key: `${item.id}-new`, text: `New account found at ${item.institution_name}.`, action: "add" });
    }
    if (item.status === "ok" && item.products.includes("transactions") && !item.historical_update_complete) {
      list.push({ ...base, key: `${item.id}-backfill`, text: `${item.institution_name}: loading 2 years of history.`, action: null });
    }
    return list;
  });

  return {
    // Every row counts, revoked included: the slot meter is the Trial plan's lifetime budget.
    slot: slotDecision(allItems.length),
    banners,
    institutions: live.map((item) => {
      const rows = byItem.get(item.id) ?? [];
      const visible = rows.filter((a) => !a.hidden);
      return {
        id: item.id,
        name: item.institution_name,
        needsRepair: item.status === "needs_repair",
        syncState: item.status === "needs_repair" ? "Needs reconnecting" : syncedLabel(item.last_synced_at, nowMs, timeZone),
        accounts: visible.map((a) => ({
          id: a.id,
          label: `${a.display_name ?? a.name ?? "Account"}${a.mask ? ` ${a.mask}` : ""}`,
          balanceCents: displayBalanceCents(a),
          spendingCash: a.is_spending_cash,
        })),
        hiddenCount: rows.length - visible.length,
      };
    }),
  };
}

/** Net worth and card status for the Accounts tab, read with the user's own client (RLS). */
export async function getAccountsFinance(db: SupabaseClient, userId: string, now: Date): Promise<AccountsFinance> {
  const data = await loadFinance(db, userId, now);
  const today = zonedDateKey(now, safeTimeZone(data.settings.timeZone, "America/New_York"));
  // 45 days covers the 30-day comparison even if the daily job missed a few runs.
  const [recent, first] = await Promise.all([
    db
      .from("balance_snapshots")
      .select("account_id, snapshot_date, current_balance, available_balance")
      .eq("user_id", userId)
      .gte("snapshot_date", addDateKeyDays(today, -45))
      .lte("snapshot_date", addDateKeyDays(today, -30)),
    db.from("balance_snapshots").select("account_id, snapshot_date, current_balance, available_balance").eq("user_id", userId).order("snapshot_date").limit(1),
  ]);
  if (recent.error || first.error) throw new Error(`Couldn't load balance history: ${(recent.error ?? first.error)!.message}`);
  const points: SnapshotPoint[] = [...(recent.data ?? []), ...(first.data ?? [])].map((r) => ({
    accountId: String(r.account_id),
    date: String(r.snapshot_date),
    currentCents: toCents(r.current_balance as number | null),
    availableCents: toCents(r.available_balance as number | null),
  }));
  return buildAccountsFinance(data, points, now);
}
