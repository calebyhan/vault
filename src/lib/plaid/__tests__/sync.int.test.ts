import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deliverAlert } from "@/lib/notifications/alerts";
import { createTestUser, deleteTestUser, localAdmin, testTokenKey } from "@/test/db";
import { FakePlaid, plaidAccount, plaidError, plaidTx } from "@/test/plaid-fakes";
import { exchangeAndStore, type LinkPlaid } from "../link";
import { SupabaseSyncStore } from "../store";
import { syncItem, type SyncItemRecord } from "../sync";

// Layer 3: syncItem and the link flow against the real schema and functions in local Supabase.
// Plaid is replayed from synthetic, Sandbox-shaped data.

let db: SupabaseClient;
let userId: string;
let store: SupabaseSyncStore;

const ACCOUNTS = [
  plaidAccount({ account_id: "acct-checking" }),
  plaidAccount({
    account_id: "acct-card",
    name: "Plaid Credit Card",
    type: "credit" as never,
    subtype: "credit card" as never,
    balances: { current: 410, available: null, limit: 2000, iso_currency_code: "USD", unofficial_currency_code: null } as never,
  }),
];

function linkPlaid(plaidItemId = `item-${crypto.randomUUID()}`): LinkPlaid & { exchanges: number } {
  const fake = {
    exchanges: 0,
    async exchange() {
      fake.exchanges += 1;
      return { accessToken: "access-sandbox-integration-token", plaidItemId };
    },
    async getAccounts() {
      return ACCOUNTS;
    },
  };
  return fake;
}

async function link(institutionId = "ins_109508") {
  const result = await exchangeAndStore(
    { db, tokenKey: testTokenKey, plaid: linkPlaid(), store },
    { userId, publicToken: "public-sandbox-x", institutionId, institutionName: "First Platypus Bank", kind: "banking" }
  );
  if (!result.ok) throw new Error(result.message);
  return result.itemId;
}

async function rows(itemId: string) {
  const { data: accounts } = await db.from("accounts").select("id").eq("item_id", itemId);
  const { data } = await db
    .from("transactions")
    .select("plaid_transaction_id, amount, pending, note, category_override")
    .in("account_id", (accounts ?? []).map((a) => a.id))
    .order("plaid_transaction_id");
  return data ?? [];
}

function backfill(plaid: FakePlaid) {
  const page = (n: number, account: string) =>
    Array.from({ length: n }, (_, i) => plaidTx({ account_id: account, amount: 10 + i + 0.99 }));
  return plaid
    .page(null, { added: page(4, "acct-checking"), has_more: true, next_cursor: "c1" })
    .page("c1", { added: page(4, "acct-card"), has_more: true, next_cursor: "c2" })
    .page("c2", { added: page(2, "acct-card"), next_cursor: "c3", transactions_update_status: "HISTORICAL_UPDATE_COMPLETE" });
}

beforeAll(async () => {
  db = localAdmin();
  store = new SupabaseSyncStore(db, testTokenKey);
});

beforeEach(async () => {
  if (userId) await deleteTestUser(db, userId);
  userId = await createTestUser(db);
});

afterAll(async () => {
  if (userId) await deleteTestUser(db, userId);
});

describe("linking", () => {
  it("stores the access token encrypted, inserts accounts and marks checking as spending cash", async () => {
    const itemId = await link();
    const { data: item } = await db.from("plaid_items").select("access_token_enc, products").eq("id", itemId).single();
    expect(Buffer.from(String(item!.access_token_enc).slice(2), "hex").toString("latin1")).not.toContain("access-sandbox");
    expect(item!.products).toEqual(["transactions", "liabilities"]);

    const loaded = await store.loadItem(itemId);
    expect(loaded.accessToken).toBe("access-sandbox-integration-token");

    const { data: accounts } = await db.from("accounts").select("plaid_account_id, is_spending_cash").eq("item_id", itemId).order("plaid_account_id");
    expect(accounts).toEqual([
      { plaid_account_id: "acct-card", is_spending_cash: false },
      { plaid_account_id: "acct-checking", is_spending_cash: true },
    ]);
  });

  it("refuses an institution that's already linked, before exchanging (Gate A)", async () => {
    await link("ins_109508");
    const plaid = linkPlaid();
    const result = await exchangeAndStore(
      { db, tokenKey: testTokenKey, plaid, store },
      { userId, publicToken: "public-sandbox-y", institutionId: "ins_109508", institutionName: "First Platypus Bank", kind: "banking" }
    );
    expect(result).toMatchObject({ ok: false, reason: "duplicate" });
    expect(plaid.exchanges).toBe(0);
  });

  it("refuses at 8 Items, counting revoked ones, before exchanging (Gate A)", async () => {
    const filler = Array.from({ length: 8 }, (_, i) => ({
      user_id: userId,
      plaid_item_id: `item-filler-${userId}-${i}`,
      institution_id: `ins_filler_${i}`,
      institution_name: `Filler ${i}`,
      access_token_enc: "\\x00",
      products: ["transactions"],
      status: i < 3 ? "revoked" : "ok",
    }));
    await db.from("plaid_items").insert(filler);
    const plaid = linkPlaid();
    const result = await exchangeAndStore(
      { db, tokenKey: testTokenKey, plaid, store },
      { userId, publicToken: "public-sandbox-z", institutionId: "ins_new", institutionName: "New Bank", kind: "banking" }
    );
    expect(result).toMatchObject({ ok: false, reason: "slots" });
    expect(plaid.exchanges).toBe(0);
  });
});

describe("syncItem against local Supabase", () => {
  it("backfills across pages, saves the cursor and flips historical_update_complete (Gate A)", async () => {
    const itemId = await link();
    const plaid = backfill(new FakePlaid());
    plaid.accounts = ACCOUNTS;

    const result = await syncItem(itemId, { store, plaid, now: () => Date.now() });

    expect(result.outcome).toBe("synced");
    expect(await rows(itemId)).toHaveLength(10);
    const { data: item } = await db
      .from("plaid_items")
      .select("transactions_cursor, historical_update_complete, last_synced_at, sync_lock_until")
      .eq("id", itemId)
      .single();
    expect(item).toMatchObject({ transactions_cursor: "c3", historical_update_complete: true, sync_lock_until: null });
    expect(item!.last_synced_at).not.toBeNull();
  });

  it("stores the Item's consent expiry from /accounts/get, and clears it once the bank reports none (M5)", async () => {
    const itemId = await link();
    const plaid = new FakePlaid();
    plaid.accounts = ACCOUNTS;
    const consent = async () =>
      (await db.from("plaid_items").select("consent_expires_at").eq("id", itemId).single()).data!.consent_expires_at as string | null;

    plaid.consentExpiresAt = "2027-03-03T12:00:00Z";
    await syncItem(itemId, { store, plaid, now: () => Date.now() });
    expect(Date.parse((await consent())!)).toBe(Date.parse("2027-03-03T12:00:00Z"));

    plaid.consentExpiresAt = null;
    await syncItem(itemId, { store, plaid, now: () => Date.now() });
    expect(await consent()).toBeNull();
  });

  it("changes no rows when run twice in a row (Gate A)", async () => {
    const itemId = await link();
    const plaid = backfill(new FakePlaid());
    plaid.accounts = ACCOUNTS;
    await syncItem(itemId, { store, plaid, now: () => Date.now() });
    const before = await rows(itemId);

    await syncItem(itemId, { store, plaid, now: () => Date.now() });

    expect(await rows(itemId)).toEqual(before);
  });

  it("keeps my category and note when a pending charge posts (Gate A)", async () => {
    const itemId = await link();
    const plaid = new FakePlaid().page(null, {
      added: [plaidTx({ transaction_id: `pend-${userId}`, account_id: "acct-card", pending: true, amount: 23.4 })],
      next_cursor: "c1",
    });
    plaid.accounts = ACCOUNTS;
    await syncItem(itemId, { store, plaid, now: () => Date.now() });
    await db
      .from("transactions")
      .update({ category_override: "ENTERTAINMENT", note: "split with roommate" })
      .eq("plaid_transaction_id", `pend-${userId}`);

    plaid.page("c1", {
      added: [
        plaidTx({ transaction_id: `post-${userId}`, account_id: "acct-card", pending: false, pending_transaction_id: `pend-${userId}`, amount: 25.4 }),
      ],
      removed: [{ transaction_id: `pend-${userId}`, account_id: "acct-card" }] as never,
      next_cursor: "c2",
    });
    await syncItem(itemId, { store, plaid, now: () => Date.now() });

    expect(await rows(itemId)).toEqual([
      { plaid_transaction_id: `post-${userId}`, amount: 25.4, pending: false, note: "split with roommate", category_override: "ENTERTAINMENT" },
    ]);
  });

  it("turns three simultaneous triggers into one apply plus one follow-up, with the real lease (Gate A)", async () => {
    const itemId = await link();
    const plaid = backfill(new FakePlaid());
    plaid.accounts = ACCOUNTS;
    plaid.delayMs = 25;

    const results = await Promise.all([1, 2, 3].map(() => syncItem(itemId, { store, plaid, now: () => Date.now() })));

    expect(results.map((r) => r.outcome).sort()).toEqual(["deferred", "deferred", "synced"]);
    expect(results.find((r) => r.outcome === "synced")!.passes).toBe(2);
    expect(await rows(itemId)).toHaveLength(10);
    expect(plaid.calls.filter((c) => c === "sync:")).toHaveLength(1);
  });

  it("ITEM_LOGIN_REQUIRED → needs_repair → one connection alert and push, slot count unchanged (Gate A)", async () => {
    const itemId = await link();
    const plaid = new FakePlaid();
    plaid.failNext.accounts = plaidError("ITEM_LOGIN_REQUIRED");
    const send = vi.fn(async () => ({ sent: 1, skipped: null }));
    const onNeedsRepair = async (item: SyncItemRecord, code: string) => {
      await deliverAlert(
        db,
        {
          userId: item.userId,
          type: "connection_broken",
          dedupeKey: `${item.id}:${code}`,
          title: `${item.institutionName} needs reconnecting`,
          body: "Open Vault to reconnect.",
          url: "/accounts",
        },
        { send }
      );
    };
    const { count: before } = await db.from("plaid_items").select("id", { count: "exact", head: true }).eq("user_id", userId);

    await syncItem(itemId, { store, plaid, now: () => Date.now(), onNeedsRepair });
    plaid.failNext.accounts = plaidError("ITEM_LOGIN_REQUIRED");
    await syncItem(itemId, { store, plaid, now: () => Date.now(), onNeedsRepair });

    const { data: item } = await db.from("plaid_items").select("status, error_code").eq("id", itemId).single();
    expect(item).toEqual({ status: "needs_repair", error_code: "ITEM_LOGIN_REQUIRED" });
    const { data: alerts } = await db.from("alerts").select("type, pushed_at").eq("user_id", userId);
    expect(alerts).toHaveLength(1);
    expect(alerts![0].type).toBe("connection_broken");
    expect(alerts![0].pushed_at).not.toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
    const { count: after } = await db.from("plaid_items").select("id", { count: "exact", head: true }).eq("user_id", userId);
    expect(after).toBe(before);

    // Update mode fixes it: the next successful sync clears the repair state on the same Item.
    await syncItem(itemId, { store, plaid, now: () => Date.now(), onNeedsRepair });
    const { data: repaired } = await db.from("plaid_items").select("status, error_code").eq("id", itemId).single();
    expect(repaired).toEqual({ status: "ok", error_code: null });
  });
});
