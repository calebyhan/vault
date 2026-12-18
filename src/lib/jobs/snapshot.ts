import type { SupabaseClient } from "@supabase/supabase-js";
import { snapshotRows, type SnapshotAccount } from "@/lib/finance/snapshots";

// The daily `snapshot` cron job (M2). It syncs every healthy Item first, so balances are today's
// and any missed webhook is caught up, then writes one balance_snapshots row per account.
// Items that need repair aren't synced (Plaid would only repeat the error) but keep their last
// known balance; revoked Items are left out entirely.

export type SnapshotDeps = {
  db: SupabaseClient;
  now: () => Date;
  syncItem: (itemId: string) => Promise<{ outcome: string }>;
};

export type SnapshotResult = {
  synced: { itemId: string; outcome: string }[];
  written: number;
};

function must<T>(what: string, result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(`snapshot: ${what} failed: ${result.error.message}`);
  return result.data as T;
}

export async function runSnapshot({ db, now, syncItem }: SnapshotDeps): Promise<SnapshotResult> {
  const items = must(
    "loading items",
    await db.from("plaid_items").select("id, status").neq("status", "revoked")
  ) as { id: string; status: string }[];

  const synced = await Promise.all(
    items
      .filter((item) => item.status === "ok")
      .map(async (item) => {
        try {
          const { outcome } = await syncItem(item.id);
          return { itemId: item.id, outcome };
        } catch (err) {
          console.error("[snapshot] sync failed; snapshotting the last known balance", {
            itemId: item.id,
            message: err instanceof Error ? err.message : String(err),
          });
          return { itemId: item.id, outcome: "error" };
        }
      })
  );

  const accounts = must(
    "loading accounts",
    await db.from("accounts").select("id, user_id, item_id, current_balance, available_balance")
  ) as SnapshotAccount[];
  const settings = must("loading settings", await db.from("settings").select("user_id, time_zone")) as {
    user_id: string;
    time_zone: string;
  }[];

  const rows = snapshotRows(
    accounts,
    new Set(items.map((i) => i.id)),
    new Map(settings.map((s) => [s.user_id, s.time_zone])),
    now()
  );
  if (rows.length > 0) {
    must("writing snapshots", await db.from("balance_snapshots").upsert(rows, { onConflict: "account_id,snapshot_date" }));
  }
  return { synced, written: rows.length };
}
