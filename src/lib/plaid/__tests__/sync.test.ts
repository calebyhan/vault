import { describe, expect, it, vi } from "vitest";
import { FakePlaid, FakeStore, plaidError, plaidTx } from "@/test/plaid-fakes";
import { syncItem } from "../sync";

function deps(store: FakeStore, plaid: FakePlaid, extra: Partial<Parameters<typeof syncItem>[1]> = {}) {
  return { store, plaid, now: () => Date.now(), ...extra };
}

describe("syncItem", () => {
  it("backfills across several pages and applies them once, with the final cursor", async () => {
    const store = new FakeStore();
    const plaid = new FakePlaid()
      .page(null, { added: [plaidTx(), plaidTx()], has_more: true, next_cursor: "c1" })
      .page("c1", { added: [plaidTx(), plaidTx()], has_more: true, next_cursor: "c2" })
      .page("c2", { added: [plaidTx()], has_more: false, next_cursor: "c3" });

    const result = await syncItem("item-row-1", deps(store, plaid));

    expect(result.outcome).toBe("synced");
    expect(store.applies).toEqual([{ expected: null, next: "c3", added: 5, modified: 0, removed: 0 }]);
    expect(store.rows.size).toBe(5);
    expect(store.item.cursor).toBe("c3");
    expect(store.item.lockUntil).toBeNull();
  });

  it("refreshes accounts before applying, so new accounts exist for their transactions", async () => {
    const store = new FakeStore();
    const plaid = new FakePlaid().page(null, { added: [plaidTx()], next_cursor: "c1" });
    await syncItem("item-row-1", deps(store, plaid));
    expect(plaid.calls.indexOf("accounts")).toBeLessThan(plaid.calls.indexOf("sync:"));
    expect(store.accountsSeen).toEqual(["acct-checking"]);
  });

  it("running twice in a row changes no rows (Gate A)", async () => {
    const store = new FakeStore();
    const plaid = new FakePlaid().page(null, { added: [plaidTx(), plaidTx()], next_cursor: "c1" });
    await syncItem("item-row-1", deps(store, plaid));
    const before = JSON.stringify([...store.rows.entries()]);

    const second = await syncItem("item-row-1", deps(store, plaid));

    expect(second.outcome).toBe("synced");
    expect(JSON.stringify([...store.rows.entries()])).toBe(before);
    expect(store.applies).toHaveLength(1); // nothing new: no second apply at all
  });

  it("restarts from the original cursor on TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION (Gate A)", async () => {
    const store = new FakeStore({ cursor: "c0" });
    const plaid = new FakePlaid();
    let firstPageCalls = 0;
    plaid.pages.set("c0", () => {
      firstPageCalls += 1;
      return firstPageCalls === 1
        ? { added: [plaidTx({ transaction_id: "tx-stale" })], modified: [], removed: [], has_more: true, next_cursor: "c1-old" }
        : { added: [plaidTx({ transaction_id: "tx-fresh" })], modified: [], removed: [], has_more: true, next_cursor: "c1-new" };
    });
    plaid.pages.set("c1-old", plaidError("TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION"));
    plaid.page("c1-new", { added: [plaidTx({ transaction_id: "tx-page2" })], next_cursor: "c2" });

    const result = await syncItem("item-row-1", deps(store, plaid));

    expect(result.outcome).toBe("synced");
    expect(plaid.calls.filter((c) => c === "sync:c0")).toHaveLength(2);
    expect(store.applies).toEqual([{ expected: "c0", next: "c2", added: 2, modified: 0, removed: 0 }]);
    expect([...store.rows.keys()].sort()).toEqual(["tx-fresh", "tx-page2"]);
  });

  it("gives up after repeated mutations without applying anything", async () => {
    const store = new FakeStore({ cursor: "c0" });
    const plaid = new FakePlaid();
    plaid.page("c0", { added: [plaidTx()], has_more: true, next_cursor: "c1" });
    plaid.pages.set("c1", plaidError("TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION"));

    const result = await syncItem("item-row-1", deps(store, plaid));

    expect(result.outcome).toBe("error");
    expect(store.applies).toHaveLength(0);
    expect(store.item.cursor).toBe("c0");
    expect(store.item.lockUntil).toBeNull();
  });

  it("keeps my note and category when a pending charge posts (Gate A)", async () => {
    const store = new FakeStore();
    const plaid = new FakePlaid().page(null, {
      added: [plaidTx({ transaction_id: "tx-pending", pending: true, amount: 23.4 })],
      next_cursor: "c1",
    });
    await syncItem("item-row-1", deps(store, plaid));
    Object.assign(store.rows.get("tx-pending")!, { note: "split with roommate", category_override: "ENTERTAINMENT" });

    plaid.page("c1", {
      added: [plaidTx({ transaction_id: "tx-posted", pending: false, pending_transaction_id: "tx-pending", amount: 25.4 })],
      removed: [{ transaction_id: "tx-pending", account_id: "acct-checking" }] as never,
      next_cursor: "c2",
    });
    await syncItem("item-row-1", deps(store, plaid));

    expect(store.rows.has("tx-pending")).toBe(false);
    expect(store.rows.get("tx-posted")).toMatchObject({ note: "split with roommate", category_override: "ENTERTAINMENT", amount: 25.4 });
  });

  it("marks the Item for repair on ITEM_LOGIN_REQUIRED and alerts once (Gate A)", async () => {
    const store = new FakeStore({ cursor: "c0" });
    const plaid = new FakePlaid();
    plaid.failNext.accounts = plaidError("ITEM_LOGIN_REQUIRED");
    const onNeedsRepair = vi.fn(async () => {});

    const result = await syncItem("item-row-1", deps(store, plaid, { onNeedsRepair }));

    expect(result).toMatchObject({ outcome: "needs_repair", errorCode: "ITEM_LOGIN_REQUIRED" });
    expect(store.item.status).toBe("needs_repair");
    expect(store.item.errorCode).toBe("ITEM_LOGIN_REQUIRED");
    expect(store.item.cursor).toBe("c0");
    expect(onNeedsRepair).toHaveBeenCalledTimes(1);
    expect(onNeedsRepair).toHaveBeenCalledWith(expect.objectContaining({ id: "item-row-1" }), "ITEM_LOGIN_REQUIRED");
    expect(store.item.lockUntil).toBeNull();
  });

  it("records other Plaid errors without marking the Item for repair", async () => {
    const store = new FakeStore();
    const plaid = new FakePlaid();
    plaid.failNext.sync = plaidError("INSTITUTION_DOWN");

    const result = await syncItem("item-row-1", deps(store, plaid));

    expect(result).toMatchObject({ outcome: "error", errorCode: "INSTITUTION_DOWN" });
    expect(store.item.status).toBe("ok");
    expect(store.item.errorCode).toBe("INSTITUTION_DOWN");
  });

  it("turns three simultaneous triggers into one apply plus one follow-up run (Gate A)", async () => {
    const store = new FakeStore();
    const plaid = new FakePlaid().page(null, { added: [plaidTx(), plaidTx(), plaidTx()], next_cursor: "c1" });
    plaid.delayMs = 20;

    const results = await Promise.all([1, 2, 3].map(() => syncItem("item-row-1", deps(store, plaid))));

    const outcomes = results.map((r) => r.outcome).sort();
    expect(outcomes).toEqual(["deferred", "deferred", "synced"]);
    expect(results.find((r) => r.outcome === "synced")!.passes).toBe(2);
    expect(store.applies).toHaveLength(1); // the follow-up found nothing new
    expect(store.rows.size).toBe(3);
    expect(plaid.calls.filter((c) => c.startsWith("sync:"))).toEqual(["sync:", "sync:c1"]);
  });

  it("stops without applying when the time budget runs out, leaving the cursor untouched", async () => {
    const store = new FakeStore({ cursor: "c0" });
    let clock = 0;
    const plaid = new FakePlaid()
      .page("c0", { added: [plaidTx()], has_more: true, next_cursor: "c1" })
      .page("c1", { added: [plaidTx()], has_more: true, next_cursor: "c2" })
      .page("c2", { added: [plaidTx()], next_cursor: "c3" });
    const original = plaid.syncTransactions.bind(plaid);
    plaid.syncTransactions = async (...args) => {
      clock += 150_000;
      return original(...args);
    };

    const result = await syncItem("item-row-1", deps(store, plaid, { now: () => clock, budgetMs: 240_000 }));

    expect(result.outcome).toBe("timeout");
    expect(store.applies).toHaveLength(0);
    expect(store.item.cursor).toBe("c0");
    expect(store.item.lockUntil).toBeNull();
  });

  it("reports a stale batch when another run already moved the cursor", async () => {
    const store = new FakeStore();
    const plaid = new FakePlaid().page(null, { added: [plaidTx()], next_cursor: "c1" });
    const apply = store.applySync.bind(store);
    store.applySync = async (...args) => {
      store.item.cursor = "moved-elsewhere";
      return apply(...args);
    };

    const result = await syncItem("item-row-1", deps(store, plaid));
    expect(result.outcome).toBe("stale");
  });

  it("refreshes liabilities, holdings and recurring streams only for products the Item has", async () => {
    const store = new FakeStore({ products: ["transactions", "liabilities"] });
    const plaid = new FakePlaid().page(null, { added: [plaidTx()], next_cursor: "c1" });
    await syncItem("item-row-1", deps(store, plaid));
    expect(plaid.calls).toEqual(expect.arrayContaining(["liabilities", "recurring"]));
    expect(plaid.calls).not.toContain("holdings");

    const investments = new FakeStore({ products: ["investments"] });
    const plaid2 = new FakePlaid();
    await syncItem("item-row-1", deps(investments, plaid2));
    expect(plaid2.calls).toEqual(["accounts", "holdings"]);
  });

  it("ignores 'not supported / not ready' errors from optional products", async () => {
    const store = new FakeStore({ products: ["transactions", "liabilities"] });
    const plaid = new FakePlaid().page(null, { added: [plaidTx()], next_cursor: "c1" });
    plaid.failNext.liabilities = plaidError("PRODUCTS_NOT_SUPPORTED");
    plaid.failNext.recurring = plaidError("PRODUCT_NOT_READY");

    const result = await syncItem("item-row-1", deps(store, plaid));
    expect(result.outcome).toBe("synced");
    expect(store.item.lastSyncedAt).not.toBeNull();
  });

  it("always releases the lease, even when the store throws", async () => {
    const store = new FakeStore();
    const plaid = new FakePlaid().page(null, { added: [plaidTx()], next_cursor: "c1" });
    store.applySync = async () => {
      throw new Error("database unavailable");
    };

    const result = await syncItem("item-row-1", deps(store, plaid));
    expect(result.outcome).toBe("error");
    expect(store.item.lockUntil).toBeNull();
  });

  it("passes Plaid's update status through, so historical_update_complete can flip", async () => {
    const store = new FakeStore();
    const markSynced = vi.spyOn(store, "markSynced");
    const plaid = new FakePlaid().page(null, {
      added: [plaidTx()],
      next_cursor: "c1",
      transactions_update_status: "HISTORICAL_UPDATE_COMPLETE",
    });
    await syncItem("item-row-1", deps(store, plaid));
    expect(markSynced).toHaveBeenCalledWith("item-row-1", expect.any(Date), "HISTORICAL_UPDATE_COMPLETE", null);
  });

  it("stores the Item's consent expiry from /accounts/get on every sync, null when the bank has none", async () => {
    const store = new FakeStore();
    const markSynced = vi.spyOn(store, "markSynced");
    const plaid = new FakePlaid();
    plaid.consentExpiresAt = "2027-03-03T00:00:00Z";
    await syncItem("item-row-1", deps(store, plaid));
    expect(markSynced).toHaveBeenLastCalledWith("item-row-1", expect.any(Date), undefined, "2027-03-03T00:00:00Z");

    // After a renewal Plaid reports the new date, or none: the Item's own value always wins.
    plaid.consentExpiresAt = null;
    await syncItem("item-row-1", deps(store, plaid));
    expect(markSynced).toHaveBeenLastCalledWith("item-row-1", expect.any(Date), undefined, null);
  });

  it("never logs the access token", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = new FakeStore();
    const plaid = new FakePlaid();
    plaid.failNext.sync = Object.assign(plaidError("INTERNAL_SERVER_ERROR", 500), {
      cause: { request: { body: '{"access_token":"access-sandbox-test-leak"}' } },
    });
    await syncItem("item-row-1", deps(store, plaid));
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("access-sandbox");
    errorLog.mockRestore();
  });
});
