// Test doubles for the sync engine. Synthetic, Sandbox-shaped data only (Rule zero).
import type { Plaid } from "plaid";
import type { ApplyRow } from "@/lib/plaid/map";
import type { PlaidPort, SyncItemRecord, SyncStore } from "@/lib/plaid/sync";

let seq = 0;

export function plaidTx(overrides: Partial<Plaid.Transaction> = {}): Plaid.Transaction {
  seq += 1;
  return {
    transaction_id: `tx-${seq}`,
    account_id: "acct-checking",
    pending: false,
    pending_transaction_id: null,
    date: "2026-12-01",
    authorized_date: "2026-12-01",
    amount: 10,
    iso_currency_code: "USD",
    unofficial_currency_code: null,
    name: "SYNTHETIC MERCHANT",
    merchant_name: "Synthetic Merchant",
    personal_finance_category: { primary: "GENERAL_MERCHANDISE", detailed: "GENERAL_MERCHANDISE_OTHER", confidence_level: "HIGH" },
    location: { address: null, city: null, region: null, postal_code: null, country: null, lat: null, lon: null, store_number: null },
    payment_channel: "in store",
    ...overrides,
  } as unknown as Plaid.Transaction;
}

export function plaidAccount(overrides: Partial<Plaid.AccountBase> = {}): Plaid.AccountBase {
  return {
    account_id: "acct-checking",
    name: "Plaid Checking",
    official_name: "Plaid Gold Standard 0% Interest Checking",
    mask: "0000",
    type: "depository",
    subtype: "checking",
    balances: { current: 110, available: 100, limit: null, iso_currency_code: "USD", unofficial_currency_code: null },
    ...overrides,
  } as unknown as Plaid.AccountBase;
}

export function plaidError(code: string, status = 400) {
  return Object.assign(new Error(`Plaid error ${code}`), {
    statusCode: status,
    body: { error_type: "ITEM_ERROR", error_code: code, error_message: code.toLowerCase(), request_id: "req-test" },
  });
}

type Page = Pick<Plaid.TransactionsSyncResponse, "added" | "modified" | "removed" | "has_more" | "next_cursor"> & {
  transactions_update_status?: string;
};

/** Plaid that answers /transactions/sync from a script keyed by the request cursor ("" = first call). */
export class FakePlaid implements PlaidPort {
  pages = new Map<string, Page | Error | (() => Page | Error)>();
  accounts: Plaid.AccountBase[] = [plaidAccount()];
  consentExpiresAt: string | null = null;
  calls: string[] = [];
  delayMs = 0;
  failNext: Record<string, Error> = {};

  page(cursor: string | null, page: Partial<Page> & { next_cursor: string }) {
    this.pages.set(cursor ?? "", { added: [], modified: [], removed: [], has_more: false, ...page });
    return this;
  }

  private async maybeDelay() {
    if (this.delayMs) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
  }

  private take(method: string) {
    const err = this.failNext[method];
    if (err) {
      delete this.failNext[method];
      throw err;
    }
  }

  async getAccounts() {
    this.calls.push("accounts");
    this.take("accounts");
    await this.maybeDelay();
    return { accounts: this.accounts, consentExpiresAt: this.consentExpiresAt };
  }

  async syncTransactions(_token: string, cursor: string | null) {
    this.calls.push(`sync:${cursor ?? ""}`);
    this.take("sync");
    await this.maybeDelay();
    const entry = this.pages.get(cursor ?? "");
    const value = typeof entry === "function" ? entry() : entry;
    if (!value) {
      // Nothing new since this cursor.
      return { added: [], modified: [], removed: [], has_more: false, next_cursor: cursor ?? "" } as unknown as Plaid.TransactionsSyncResponse;
    }
    if (value instanceof Error) throw value;
    return value as unknown as Plaid.TransactionsSyncResponse;
  }

  async getLiabilities() {
    this.calls.push("liabilities");
    this.take("liabilities");
    return { credit: [], mortgage: [], student: [] } as unknown as Plaid.LiabilitiesObject;
  }

  async getHoldings() {
    this.calls.push("holdings");
    this.take("holdings");
    return { holdings: [], securities: [] };
  }

  async getRecurring() {
    this.calls.push("recurring");
    this.take("recurring");
    return { inflow_streams: [], outflow_streams: [] };
  }
}

/** In-memory store with the same lease and cursor semantics as migration 003. */
export class FakeStore implements SyncStore {
  item: SyncItemRecord & { lockUntil: number | null; requested: boolean; lastSyncedAt: Date | null; errorCode: string | null };
  rows = new Map<string, ApplyRow & { note?: string | null; category_override?: string | null }>();
  applies: { expected: string | null; next: string; added: number; modified: number; removed: number }[] = [];
  accountsSeen: string[] = [];
  now: () => number;

  constructor(opts: { products?: string[]; cursor?: string | null; now?: () => number } = {}) {
    this.now = opts.now ?? (() => Date.now());
    this.item = {
      id: "item-row-1",
      userId: "user-1",
      plaidItemId: "item-sandbox-1",
      accessToken: "access-sandbox-test",
      cursor: opts.cursor ?? null,
      products: opts.products ?? ["transactions"],
      institutionName: "First Platypus Bank",
      status: "ok",
      lockUntil: null,
      requested: false,
      lastSyncedAt: null,
      errorCode: null,
    };
  }

  async acquireLease() {
    if (this.item.lockUntil !== null && this.item.lockUntil > this.now()) {
      this.item.requested = true;
      return false;
    }
    this.item.lockUntil = this.now() + 300_000;
    this.item.requested = false;
    return true;
  }

  async releaseLease() {
    const requested = this.item.requested;
    this.item.lockUntil = null;
    this.item.requested = false;
    return requested;
  }

  async loadItem() {
    return { ...this.item };
  }

  async upsertAccounts(_item: SyncItemRecord, accounts: Plaid.AccountBase[]) {
    this.accountsSeen = accounts.map((a) => a.account_id);
  }

  async applySync(_itemId: string, expected: string | null, next: string, added: ApplyRow[], modified: ApplyRow[], removed: string[]) {
    if (this.item.cursor !== expected) return { applied: false };
    for (const row of [...added, ...modified]) {
      const existing = this.rows.get(row.plaid_transaction_id);
      const pendingSource = row.pending_transaction_id ? this.rows.get(row.pending_transaction_id) : undefined;
      this.rows.set(row.plaid_transaction_id, {
        ...row,
        note: existing?.note ?? pendingSource?.note ?? null,
        category_override: existing?.category_override ?? pendingSource?.category_override ?? null,
      });
    }
    for (const id of removed) this.rows.delete(id);
    this.item.cursor = next;
    this.applies.push({ expected, next, added: added.length, modified: modified.length, removed: removed.length });
    return { applied: true };
  }

  async saveLiabilities() {}
  async saveHoldings() {}
  async saveRecurring() {}

  async markSynced(_itemId: string, at: Date) {
    this.item.lastSyncedAt = at;
    this.item.errorCode = null;
    this.item.status = "ok";
  }

  async markFailed(_itemId: string, code: string | null, needsRepair: boolean) {
    this.item.errorCode = code;
    if (needsRepair) this.item.status = "needs_repair";
  }
}
