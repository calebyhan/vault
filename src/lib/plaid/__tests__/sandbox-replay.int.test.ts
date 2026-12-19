import type { SupabaseClient } from "@supabase/supabase-js";
import type { Plaid } from "plaid";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import accounts from "@/test/fixtures/plaid/sandbox/accounts.json";
import backfill from "@/test/fixtures/plaid/sandbox/backfill.json";
import loginRequiredError from "@/test/fixtures/plaid/sandbox/loginRequiredError.json";
import recurring from "@/test/fixtures/plaid/sandbox/recurring.json";
import update from "@/test/fixtures/plaid/sandbox/update.json";
import { createTestUser, deleteTestUser, localAdmin, testTokenKey } from "@/test/db";
import { exchangeAndStore } from "../link";
import { SupabaseSyncStore } from "../store";
import { syncItem, type PlaidPort } from "../sync";

// Layer 3: real Plaid Sandbox responses (npm run record:sandbox -- --write), replayed through
// syncItem into the real schema. Each cron run consumes exactly the pages Plaid returned for it.

type Recorded = { request_cursor: string; response: Plaid.TransactionsSyncResponse };
const BACKFILL = backfill as unknown as Recorded[];
const UPDATE = update as unknown as Recorded[];
const ACCOUNTS = accounts as unknown as Plaid.AccountBase[];

/** Answers /transactions/sync from the recording, in order, per request cursor (null = ""). */
class ReplayPlaid implements PlaidPort {
  private queues = new Map<string, Plaid.TransactionsSyncResponse[]>();
  accountsError: unknown = null;

  load(pages: Recorded[]) {
    for (const { request_cursor, response } of pages) {
      const queue = this.queues.get(request_cursor) ?? [];
      queue.push(response);
      this.queues.set(request_cursor, queue);
    }
    return this;
  }

  remaining() {
    return [...this.queues.values()].reduce((n, q) => n + q.length, 0);
  }

  async getAccounts() {
    if (this.accountsError) throw this.accountsError;
    return { accounts: ACCOUNTS, consentExpiresAt: null };
  }

  async syncTransactions(_token: string, cursor: string | null) {
    const next = this.queues.get(cursor ?? "")?.shift();
    if (!next) throw new Error(`no recorded page for cursor ${JSON.stringify(cursor ?? "")}`);
    return next;
  }

  async getLiabilities() {
    return { credit: [], mortgage: [], student: [] } as unknown as Plaid.LiabilitiesObject;
  }

  async getHoldings() {
    return { holdings: [], securities: [] };
  }

  async getRecurring() {
    return recurring as unknown as { inflow_streams: Plaid.TransactionStream[]; outflow_streams: Plaid.TransactionStream[] };
  }
}

let db: SupabaseClient;
let userId: string;
let store: SupabaseSyncStore;

/** One cron run per recorded poll: the polls before data was ready each end on has_more = false. */
const pollRuns = (pages: Recorded[]) => pages.filter((p) => !p.response.has_more).length;
const uniqueIds = (pages: Recorded[], pick: (r: Plaid.TransactionsSyncResponse) => { transaction_id: string }[]) =>
  new Set(pages.flatMap((p) => pick(p.response).map((t) => t.transaction_id)));

async function link() {
  const result = await exchangeAndStore(
    {
      db,
      tokenKey: testTokenKey,
      store,
      plaid: {
        async exchange() {
          return { accessToken: "access-sandbox-replay", plaidItemId: `item-${crypto.randomUUID()}` };
        },
        async getAccounts() {
          return ACCOUNTS;
        },
      },
    },
    { userId, publicToken: "public-sandbox-replay", institutionId: "ins_109508", institutionName: "First Platypus Bank", kind: "banking" }
  );
  if (!result.ok) throw new Error(result.message);
  return result.itemId;
}

async function transactions(itemId: string) {
  const { data: accts } = await db.from("accounts").select("id").eq("item_id", itemId);
  const { data, error } = await db
    .from("transactions")
    .select("plaid_transaction_id, pending, note")
    .in("account_id", (accts ?? []).map((a) => a.id));
  if (error) throw error;
  return data ?? [];
}

async function item(itemId: string) {
  const { data, error } = await db
    .from("plaid_items")
    .select("cursor:transactions_cursor, status, error_code, initial_update_complete, historical_update_complete")
    .eq("id", itemId)
    .single();
  if (error) throw error;
  return data;
}

async function replayBackfill(itemId: string, plaid: ReplayPlaid) {
  const deps = { store, plaid, now: () => Date.now() };
  const runs = pollRuns(BACKFILL);
  for (let run = 1; run <= runs; run++) {
    const result = await syncItem(itemId, deps);
    expect(result.outcome, `run ${run}`).toBe("synced");
  }
}

beforeAll(() => {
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

describe("Sandbox recording replay", () => {
  it("the recording is the shape these tests assume", () => {
    expect(BACKFILL.at(-1)!.response.transactions_update_status).toBe("HISTORICAL_UPDATE_COMPLETE");
    expect(UPDATE[0].request_cursor).toBe(BACKFILL.at(-1)!.response.next_cursor);
    expect(UPDATE.flatMap((p) => p.response.removed).length).toBeGreaterThan(0);
  });

  it("polls before the data is ready store nothing and leave the cursor unset", async () => {
    const itemId = await link();
    const plaid = new ReplayPlaid().load(BACKFILL);
    const first = BACKFILL[0].response;
    expect(first.added).toHaveLength(0);
    expect(first.next_cursor).toBe("");

    expect((await syncItem(itemId, { store, plaid, now: () => Date.now() })).outcome).toBe("synced");
    expect(await transactions(itemId)).toHaveLength(0);
    expect((await item(itemId)).cursor).toBeNull();
  });

  it("the recorded backfill, one cron run per poll, stores every transaction once", async () => {
    const itemId = await link();
    const plaid = new ReplayPlaid().load(BACKFILL);
    await replayBackfill(itemId, plaid);

    expect(plaid.remaining()).toBe(0);
    const stored = await transactions(itemId);
    const added = BACKFILL.flatMap((p) => p.response.added);
    expect(stored).toHaveLength(uniqueIds(BACKFILL, (r) => r.added).size);
    expect(stored.filter((t) => t.pending)).toHaveLength(added.filter((t) => t.pending).length);
    expect(await item(itemId)).toMatchObject({
      cursor: BACKFILL.at(-1)!.response.next_cursor,
      status: "ok",
      initial_update_complete: true,
      historical_update_complete: true,
    });
  });

  it("the recorded refresh posts pending charges, removes the pending rows and keeps my note", async () => {
    const itemId = await link();
    const plaid = new ReplayPlaid().load(BACKFILL).load(UPDATE);
    await replayBackfill(itemId, plaid);

    const posted = UPDATE.flatMap((p) => p.response.added).filter((t) => t.pending_transaction_id);
    const pendingId = posted[0].pending_transaction_id!;
    await db.from("transactions").update({ note: "split with roommate" }).eq("plaid_transaction_id", pendingId);

    expect((await syncItem(itemId, { store, plaid, now: () => Date.now() })).outcome).toBe("synced");
    expect(plaid.remaining()).toBe(0);

    const stored = await transactions(itemId);
    const ids = new Set(stored.map((t) => t.plaid_transaction_id));
    const removed = UPDATE.flatMap((p) => p.response.removed.map((r) => r.transaction_id));
    for (const id of removed) expect(ids.has(id), id).toBe(false);
    for (const t of posted) expect(ids.has(t.transaction_id), t.transaction_id).toBe(true);
    expect(stored.find((t) => t.plaid_transaction_id === posted[0].transaction_id)?.note).toBe("split with roommate");

    const expected = new Set([...uniqueIds(BACKFILL, (r) => r.added), ...uniqueIds(UPDATE, (r) => r.added)]);
    for (const id of removed) expected.delete(id);
    expect(stored).toHaveLength(expected.size);
    expect((await item(itemId)).cursor).toBe(UPDATE.at(-1)!.response.next_cursor);
  });

  it("stores the recorded recurring streams against the right accounts", async () => {
    const itemId = await link();
    await replayBackfill(itemId, new ReplayPlaid().load(BACKFILL));

    const { data } = await db.from("recurring_streams").select("direction, account_id").eq("user_id", userId);
    const outflow = (recurring as { outflow_streams: unknown[] }).outflow_streams.length;
    const inflow = (recurring as { inflow_streams: unknown[] }).inflow_streams.length;
    expect(data!.filter((s) => s.direction === "outflow")).toHaveLength(outflow);
    expect(data!.filter((s) => s.direction === "inflow")).toHaveLength(inflow);
    expect(data!.every((s) => s.account_id !== null)).toBe(true);
  });

  it("the recorded ITEM_LOGIN_REQUIRED error marks the Item for repair", async () => {
    const itemId = await link();
    const plaid = new ReplayPlaid();
    plaid.accountsError = Object.assign(new Error("ITEM_LOGIN_REQUIRED"), { statusCode: 400, body: loginRequiredError });

    const result = await syncItem(itemId, { store, plaid, now: () => Date.now() });
    expect(result).toMatchObject({ outcome: "needs_repair", errorCode: "ITEM_LOGIN_REQUIRED" });
    expect(await item(itemId)).toMatchObject({ status: "needs_repair", error_code: "ITEM_LOGIN_REQUIRED" });
  });
});
