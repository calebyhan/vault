import type { Plaid } from "plaid";
import { toApplyRow, type ApplyRow } from "./map";
import { plaidErrorSummary } from "./redact";

// syncItem: the one code path for all data work (plan: "Plaid integration and sync flow").
// Webhooks, cron and "Sync now" all call it. The database and Plaid are injected so the
// engine is tested with fakes (unit) and against local Supabase (integration).
//
// Departure from the plan's sketch, recorded in the plan: accounts are refreshed *before*
// transactions are applied (so a brand-new account exists for its rows), and there is no
// mid-pagination checkpoint. Plaid's docs never say a has_more=true cursor may be saved and
// resumed, and tell you to fetch all updates before persisting, so a run that hits its time
// budget applies nothing and the next trigger starts again from the saved cursor.

export type SyncItemRecord = {
  id: string;
  userId: string;
  plaidItemId: string;
  accessToken: string;
  cursor: string | null;
  products: string[];
  institutionName: string;
  status: string;
};

export interface SyncStore {
  acquireLease(itemId: string): Promise<boolean>;
  releaseLease(itemId: string): Promise<boolean>;
  loadItem(itemId: string): Promise<SyncItemRecord>;
  upsertAccounts(item: SyncItemRecord, accounts: Plaid.AccountBase[]): Promise<void>;
  applySync(
    itemId: string,
    expectedCursor: string | null,
    nextCursor: string,
    added: ApplyRow[],
    modified: ApplyRow[],
    removed: string[]
  ): Promise<{ applied: boolean }>;
  saveLiabilities(item: SyncItemRecord, liabilities: Plaid.LiabilitiesObject): Promise<void>;
  saveHoldings(item: SyncItemRecord, holdings: Plaid.Holding[], securities: Plaid.Security[]): Promise<void>;
  saveRecurring(item: SyncItemRecord, inflow: Plaid.TransactionStream[], outflow: Plaid.TransactionStream[]): Promise<void>;
  markSynced(itemId: string, at: Date, updateStatus: string | undefined, consentExpiresAt: string | null): Promise<void>;
  markFailed(itemId: string, code: string | null, needsRepair: boolean): Promise<void>;
}

export interface PlaidPort {
  /** /accounts/get: the accounts, and the Item's consent expiry it carries (null when the bank has none). */
  getAccounts(accessToken: string): Promise<{ accounts: Plaid.AccountBase[]; consentExpiresAt: string | null }>;
  syncTransactions(accessToken: string, cursor: string | null, count: number): Promise<Plaid.TransactionsSyncResponse>;
  getLiabilities(accessToken: string): Promise<Plaid.LiabilitiesObject>;
  getHoldings(accessToken: string): Promise<{ holdings: Plaid.Holding[]; securities: Plaid.Security[] }>;
  getRecurring(accessToken: string): Promise<{ inflow_streams: Plaid.TransactionStream[]; outflow_streams: Plaid.TransactionStream[] }>;
}

export type SyncDeps = {
  store: SyncStore;
  plaid: PlaidPort;
  now: () => number;
  /** Vercel Hobby stops functions at 300 s; stop well before. */
  budgetMs?: number;
  onNeedsRepair?: (item: SyncItemRecord, code: string) => Promise<void>;
};

export type SyncOutcome = "synced" | "deferred" | "stale" | "timeout" | "needs_repair" | "error";
export type SyncResult = {
  outcome: SyncOutcome;
  passes: number;
  errorCode?: string | null;
  added: number;
  modified: number;
  removed: number;
};

const PAGE_SIZE = 500;
const DEFAULT_BUDGET_MS = 240_000;
const MAX_MUTATION_RESTARTS = 3;
const MAX_PASSES = 3;

const MUTATION_DURING_PAGINATION = "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION";

/** Errors the user fixes through Link update mode. */
export const REPAIR_CODES = new Set([
  "ITEM_LOGIN_REQUIRED",
  "PENDING_EXPIRATION",
  "PENDING_DISCONNECT",
  "ACCESS_NOT_GRANTED",
  "INVALID_CREDENTIALS",
  "INVALID_MFA",
  "INVALID_UPDATED_USERNAME",
  "ITEM_LOCKED",
  "USER_SETUP_REQUIRED",
  "INSUFFICIENT_CREDENTIALS",
  "MFA_NOT_SUPPORTED",
  "NO_ACCOUNTS",
]);

/** "This Item doesn't have / isn't ready for this product": skip that product quietly. */
const OPTIONAL_PRODUCT_CODES = new Set([
  "PRODUCT_NOT_READY",
  "PRODUCTS_NOT_SUPPORTED",
  "PRODUCT_NOT_ENABLED",
  "INVALID_PRODUCT",
  "NO_LIABILITY_ACCOUNTS",
  "NO_INVESTMENT_ACCOUNTS",
  "NO_INVESTMENT_AUTH_ACCOUNTS",
  "ADDITIONAL_CONSENT_REQUIRED",
]);

class SyncTimeout extends Error {}

function errorCode(err: unknown): string | null {
  return plaidErrorSummary(err).code;
}

type Collected = {
  added: Plaid.Transaction[];
  modified: Plaid.Transaction[];
  removed: string[];
  nextCursor: string;
  updateStatus?: string;
};

async function collectSync(plaid: PlaidPort, token: string, startCursor: string | null, deadline: number, now: () => number) {
  for (let attempt = 0; attempt <= MAX_MUTATION_RESTARTS; attempt++) {
    const collected: Collected = { added: [], modified: [], removed: [], nextCursor: startCursor ?? "" };
    let cursor = startCursor;
    try {
      for (;;) {
        if (now() > deadline) throw new SyncTimeout();
        const page = await plaid.syncTransactions(token, cursor, PAGE_SIZE);
        collected.added.push(...page.added);
        collected.modified.push(...page.modified);
        collected.removed.push(...page.removed.map((r) => r.transaction_id));
        collected.nextCursor = page.next_cursor;
        collected.updateStatus = (page as { transactions_update_status?: string }).transactions_update_status;
        cursor = page.next_cursor;
        if (!page.has_more) return collected;
      }
    } catch (err) {
      // Plaid: on a mutation during pagination, throw the batch away and restart the whole
      // loop from the cursor the update started at.
      if (errorCode(err) === MUTATION_DURING_PAGINATION && attempt < MAX_MUTATION_RESTARTS) continue;
      throw err;
    }
  }
  throw new Error("unreachable");
}

async function optional<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    const code = errorCode(err);
    if (code && REPAIR_CODES.has(code)) throw err;
    if (code && OPTIONAL_PRODUCT_CODES.has(code)) return null;
    console.error("[sync] optional product refresh failed", plaidErrorSummary(err));
    return null;
  }
}

async function syncOnce(itemId: string, deps: SyncDeps): Promise<Omit<SyncResult, "passes">> {
  const { store, plaid, now } = deps;
  const deadline = now() + (deps.budgetMs ?? DEFAULT_BUDGET_MS);
  const item = await store.loadItem(itemId);
  const token = item.accessToken;

  // Balances come from /accounts/get (cached), not /accounts/balance/get (hits the bank, rate-limited).
  const { accounts, consentExpiresAt } = await plaid.getAccounts(token);
  await store.upsertAccounts(item, accounts);

  let counts = { added: 0, modified: 0, removed: 0 };
  let updateStatus: string | undefined;

  if (item.products.includes("transactions")) {
    const collected = await collectSync(plaid, token, item.cursor, deadline, now);
    updateStatus = collected.updateStatus;
    const changed =
      collected.added.length + collected.modified.length + collected.removed.length > 0 ||
      collected.nextCursor !== (item.cursor ?? "");
    if (changed) {
      const { applied } = await store.applySync(
        item.id,
        item.cursor,
        collected.nextCursor,
        collected.added.map(toApplyRow),
        collected.modified.map(toApplyRow),
        collected.removed
      );
      if (!applied) return { outcome: "stale", added: 0, modified: 0, removed: 0 };
      counts = { added: collected.added.length, modified: collected.modified.length, removed: collected.removed.length };
    }

    const recurring = await optional(() => plaid.getRecurring(token));
    if (recurring) await store.saveRecurring(item, recurring.inflow_streams, recurring.outflow_streams);
  }

  if (item.products.includes("liabilities")) {
    const liabilities = await optional(() => plaid.getLiabilities(token));
    if (liabilities) await store.saveLiabilities(item, liabilities);
  }

  if (item.products.includes("investments")) {
    const holdings = await optional(() => plaid.getHoldings(token));
    if (holdings) await store.saveHoldings(item, holdings.holdings, holdings.securities);
  }

  await store.markSynced(item.id, new Date(now()), updateStatus, consentExpiresAt);
  return { outcome: "synced", ...counts };
}

async function runPass(itemId: string, deps: SyncDeps): Promise<Omit<SyncResult, "passes">> {
  const empty = { added: 0, modified: 0, removed: 0 };
  try {
    return await syncOnce(itemId, deps);
  } catch (err) {
    if (err instanceof SyncTimeout) {
      console.error("[sync] time budget exhausted; nothing applied, next trigger starts from the saved cursor", { itemId });
      return { outcome: "timeout", ...empty };
    }

    const summary = plaidErrorSummary(err);
    const needsRepair = summary.code !== null && REPAIR_CODES.has(summary.code);
    console.error("[sync] failed", { itemId, ...summary });
    try {
      await deps.store.markFailed(itemId, summary.code ?? "SYNC_FAILED", needsRepair);
      if (needsRepair && deps.onNeedsRepair) {
        await deps.onNeedsRepair(await deps.store.loadItem(itemId), summary.code!);
      }
    } catch (recordErr) {
      console.error("[sync] could not record the failure", { itemId, ...plaidErrorSummary(recordErr) });
    }
    return { outcome: needsRepair ? "needs_repair" : "error", errorCode: summary.code, ...empty };
  }
}

export async function syncItem(itemId: string, deps: SyncDeps): Promise<SyncResult> {
  if (!(await deps.store.acquireLease(itemId))) {
    // Another run holds the lease; it saw our sync_requested flag and will run once more.
    return { outcome: "deferred", passes: 0, added: 0, modified: 0, removed: 0 };
  }

  const total: SyncResult = { outcome: "synced", passes: 0, added: 0, modified: 0, removed: 0 };
  for (;;) {
    const result = await runPass(itemId, deps);
    total.passes += 1;
    total.outcome = result.outcome;
    total.errorCode = result.errorCode;
    total.added += result.added;
    total.modified += result.modified;
    total.removed += result.removed;

    let again = false;
    try {
      again = await deps.store.releaseLease(itemId);
    } catch (err) {
      console.error("[sync] could not release the lease; it expires on its own", { itemId, ...plaidErrorSummary(err) });
    }
    if (!again || result.outcome !== "synced" || total.passes >= MAX_PASSES) return total;
    if (!(await deps.store.acquireLease(itemId))) return total;
  }
}
