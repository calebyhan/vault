import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, localAdmin } from "@/test/db";
import { runSnapshot } from "../snapshot";

// Layer 3: the daily snapshot job against the real schema in local Supabase. Plaid is faked:
// "syncing" an Item here just moves its account balance, so the test can see the order.

let db: SupabaseClient;
let userId: string;

async function insertItem(status: "ok" | "needs_repair" | "revoked", n: number) {
  const { data, error } = await db
    .from("plaid_items")
    .insert(
      {
        user_id: userId,
        plaid_item_id: `snap-${status}-${crypto.randomUUID()}`,
        institution_id: `ins_snap_${n}`,
        institution_name: `Snapshot Bank ${n}`,
        access_token_enc: "\\x00",
        products: ["transactions"],
        status,
      },
      { defaultToNull: false }
    )
    .select("id")
    .single();
  if (error) throw error;
  const { data: account, error: accountError } = await db
    .from("accounts")
    .insert({
      user_id: userId,
      item_id: data.id,
      plaid_account_id: `snap-acct-${crypto.randomUUID()}`,
      name: `Account ${n}`,
      type: "depository",
      subtype: "checking",
      current_balance: 100,
      available_balance: 90,
    })
    .select("id")
    .single();
  if (accountError) throw accountError;
  return { itemId: data.id as string, accountId: account.id as string };
}

async function snapshots() {
  const { data, error } = await db
    .from("balance_snapshots")
    .select("account_id, snapshot_date, current_balance, available_balance")
    .eq("user_id", userId)
    .order("account_id");
  if (error) throw error;
  return data;
}

/** A fake syncItem: bumps the Item's balances, or fails for the ids in `failing`. */
function fakeSync(failing = new Set<string>()) {
  const calls: string[] = [];
  const syncItem = async (itemId: string) => {
    calls.push(itemId);
    if (failing.has(itemId)) throw new Error("plaid down");
    await new Promise((resolve) => setTimeout(resolve, 100)); // a real sync takes a while
    await db.from("accounts").update({ current_balance: 250, available_balance: 240 }).eq("item_id", itemId);
    return { outcome: "synced" };
  };
  return { calls, syncItem };
}

beforeAll(() => {
  db = localAdmin();
});

beforeEach(async () => {
  if (userId) await deleteTestUser(db, userId);
  userId = await createTestUser(db);
});

afterAll(async () => {
  if (userId) await deleteTestUser(db, userId);
});

describe("runSnapshot", () => {
  it("syncs each healthy Item first, then snapshots the fresh balances", async () => {
    const ok = await insertItem("ok", 1);
    const { calls, syncItem } = fakeSync();

    const result = await runSnapshot({ db, now: () => new Date("2026-12-19T04:30:00Z"), syncItem });

    expect(calls).toContain(ok.itemId);
    expect(result.synced).toContainEqual({ itemId: ok.itemId, outcome: "synced" });
    expect(await snapshots()).toEqual([
      { account_id: ok.accountId, snapshot_date: "2026-12-18", current_balance: 250, available_balance: 240 },
    ]);
  });

  it("doesn't sync Items that need repair or were revoked; keeps the last known balance of a broken one", async () => {
    const broken = await insertItem("needs_repair", 2);
    const revoked = await insertItem("revoked", 3);
    const { calls, syncItem } = fakeSync();

    await runSnapshot({ db, now: () => new Date("2026-12-18T20:00:00Z"), syncItem });

    expect(calls).not.toContain(broken.itemId);
    expect(calls).not.toContain(revoked.itemId);
    expect(await snapshots()).toEqual([
      { account_id: broken.accountId, snapshot_date: "2026-12-18", current_balance: 100, available_balance: 90 },
    ]);
  });

  it("still snapshots when a sync fails, and reports the failure", async () => {
    const failing = await insertItem("ok", 4);
    const { syncItem } = fakeSync(new Set([failing.itemId]));

    const result = await runSnapshot({ db, now: () => new Date("2026-12-18T20:00:00Z"), syncItem });

    expect(result.synced).toContainEqual({ itemId: failing.itemId, outcome: "error" });
    expect(await snapshots()).toEqual([
      { account_id: failing.accountId, snapshot_date: "2026-12-18", current_balance: 100, available_balance: 90 },
    ]);
  });

  it("a second run the same day replaces that day's row instead of adding one", async () => {
    const ok = await insertItem("ok", 5);
    const now = () => new Date("2026-12-18T20:00:00Z");
    await runSnapshot({ db, now, syncItem: async () => ({ outcome: "synced" }) });
    await runSnapshot({ db, now, syncItem: fakeSync().syncItem });

    expect(await snapshots()).toEqual([
      { account_id: ok.accountId, snapshot_date: "2026-12-18", current_balance: 250, available_balance: 240 },
    ]);
  });

  it("dates the snapshot in settings.time_zone", async () => {
    await insertItem("ok", 6);
    await db.from("settings").insert({ user_id: userId, time_zone: "Asia/Tokyo" });

    await runSnapshot({ db, now: () => new Date("2026-12-18T20:00:00Z"), syncItem: async () => ({ outcome: "synced" }) });

    expect((await snapshots())[0].snapshot_date).toBe("2026-12-19");
  });
});
