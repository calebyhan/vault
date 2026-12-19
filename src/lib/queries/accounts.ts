import type { SupabaseClient } from "@supabase/supabase-js";
import { displayBalanceCents } from "@/lib/finance/accounts";
import { consentNotice } from "@/lib/finance/consent";
import { toCents } from "@/lib/finance/money";
import type { SnapshotPoint } from "@/lib/finance/net-worth";
import type { AccountType } from "@/lib/finance/types";
import { addDateKeyDays, safeTimeZone, zonedDateKey } from "@/lib/time-zone";
import { balanceHistory, holdingsView, type BalanceHistory, type HoldingInput, type HoldingsView } from "@/lib/views/account-sheet";
import { buildAccountsFinance, type AccountsFinance } from "@/lib/views/accounts-finance";
import { fetchAll, loadFinance } from "./finance";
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
  consent_expires_at: string | null;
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

export type Banner = { key: string; itemId: string; institution: string; text: string; action: "repair" | "add" | "renew" | null };

export type AccountsView = {
  slot: SlotDecision;
  banners: Banner[];
  institutions: {
    id: string;
    name: string;
    needsRepair: boolean;
    syncState: string;
    accounts: { id: string; label: string; mask: string | null; balanceCents: number | null; spendingCash: boolean }[];
    hidden: { id: string; label: string; mask: string | null; balanceCents: number | null; spendingCash: boolean }[];
    hiddenCount: number;
  }[];
};

export async function getAccountsView(supabase: SupabaseClient, nowMs: number): Promise<AccountsView> {
  const [items, accounts, settings] = await Promise.all([
    supabase
      .from("plaid_items")
      .select("id, institution_name, products, status, historical_update_complete, new_accounts_available, last_synced_at, consent_expires_at")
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
    const consent = consentNotice(
      { id: item.id, institution: item.institution_name, status: item.status, consentExpiresAt: item.consent_expires_at },
      new Date(nowMs),
      timeZone
    );
    if (consent) list.push({ ...base, key: `${item.id}-consent`, text: consent.text, action: "renew" });
    if (item.new_accounts_available) {
      list.push({ ...base, key: `${item.id}-new`, text: `New account found at ${item.institution_name}.`, action: "add" });
    }
    if (item.status === "ok" && item.products.includes("transactions") && !item.historical_update_complete) {
      list.push({ ...base, key: `${item.id}-backfill`, text: `${item.institution_name}: loading 2 years of history.`, action: null });
    }
    return list;
  });
  // Most urgent first, as on Home: broken, access about to end, loading history, new accounts.
  const order: Banner["action"][] = ["repair", "renew", null, "add"];
  banners.sort((a, b) => order.indexOf(a.action) - order.indexOf(b.action));

  const row = (a: AccountRow) => ({
    id: a.id,
    label: `${a.display_name ?? a.name ?? "Account"}${a.mask ? ` ${a.mask}` : ""}`,
    mask: a.mask,
    balanceCents: displayBalanceCents(a),
    spendingCash: a.is_spending_cash,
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
        accounts: visible.map(row),
        hidden: rows.filter((a) => a.hidden).map(row),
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

export type AccountDetails = {
  officialName: string | null;
  plaidName: string | null;
  displayName: string | null;
  subtype: string | null;
  type: AccountType;
  currentCents: number | null;
  availableCents: number | null;
  history: BalanceHistory | null;
  holdings: HoldingsView | null;
};

const HISTORY_DAYS = 180;
const ACCOUNT_TYPES = new Set(["depository", "credit", "loan", "investment"]);

/** What each account's sheet shows: names, balances, up to 180 days of history, and holdings. */
export async function getAccountDetails(db: SupabaseClient, userId: string, now: Date): Promise<Map<string, AccountDetails>> {
  const from = addDateKeyDays(zonedDateKey(now, "America/New_York"), -HISTORY_DAYS);
  const [accounts, snapshots, holdings] = await Promise.all([
    db.from("accounts").select("id, name, official_name, display_name, type, subtype, current_balance, available_balance").eq("user_id", userId),
    fetchAll("snapshots", (a, b) =>
      db
        .from("balance_snapshots")
        .select("account_id, snapshot_date, current_balance, available_balance")
        .eq("user_id", userId)
        .gte("snapshot_date", from)
        .order("snapshot_date")
        .order("account_id")
        .range(a, b)
    ),
    db.from("holdings").select("account_id, quantity, cost_basis, institution_value, securities(name, ticker, close_price_as_of)").eq("user_id", userId),
  ]);
  if (accounts.error || holdings.error) throw new Error(`Couldn't load account details: ${(accounts.error ?? holdings.error)!.message}`);

  const historyBy = new Map<string, SnapshotPoint[]>();
  for (const r of snapshots) {
    const id = String(r.account_id);
    historyBy.set(id, [
      ...(historyBy.get(id) ?? []),
      { accountId: id, date: String(r.snapshot_date), currentCents: toCents(r.current_balance as number | null), availableCents: toCents(r.available_balance as number | null) },
    ]);
  }
  const holdingsBy = new Map<string, HoldingInput[]>();
  for (const h of (holdings.data ?? []) as unknown as {
    account_id: string;
    quantity: number | null;
    cost_basis: number | null;
    institution_value: number | null;
    securities: { name: string | null; ticker: string | null; close_price_as_of: string | null } | null;
  }[]) {
    holdingsBy.set(h.account_id, [
      ...(holdingsBy.get(h.account_id) ?? []),
      {
        name: h.securities?.name ?? h.securities?.ticker ?? "Holding",
        ticker: h.securities?.ticker ?? null,
        quantity: h.quantity === null ? null : Number(h.quantity),
        valueCents: toCents(h.institution_value) ?? 0,
        costBasisCents: toCents(h.cost_basis),
        priceAsOf: h.securities?.close_price_as_of ?? null,
      },
    ]);
  }

  return new Map(
    (accounts.data ?? []).map((a) => {
      const type = (ACCOUNT_TYPES.has(String(a.type)) ? a.type : "other") as AccountType;
      return [
        String(a.id),
        {
          officialName: (a.official_name as string | null) ?? null,
          plaidName: (a.name as string | null) ?? null,
          displayName: (a.display_name as string | null) ?? null,
          subtype: (a.subtype as string | null) ?? null,
          type,
          currentCents: toCents(a.current_balance as number | null),
          availableCents: toCents(a.available_balance as number | null),
          history: balanceHistory(historyBy.get(String(a.id)) ?? [], type),
          holdings: type === "investment" ? holdingsView(holdingsBy.get(String(a.id)) ?? []) : null,
        },
      ];
    })
  );
}
