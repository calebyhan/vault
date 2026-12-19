import type { SupabaseClient } from "@supabase/supabase-js";
import type { Plaid } from "plaid";
import { decryptToken, fromPgBytea } from "@/lib/crypto/token";
import type { ApplyRow } from "./map";
import type { SyncItemRecord, SyncStore } from "./sync";

// SyncStore over Supabase with the service-role (secret key) client. The access token is
// decrypted only in memory, for the duration of a sync.

const LEASE_SECONDS = 300;

function check<T>(result: { data: T; error: { message: string; code?: string } | null }, what: string): T {
  if (result.error) throw new Error(`${what} failed: ${result.error.code ?? ""} ${result.error.message}`.trim());
  return result.data;
}

export class SupabaseSyncStore implements SyncStore {
  constructor(
    private readonly db: SupabaseClient,
    private readonly tokenKey: Buffer
  ) {}

  async acquireLease(itemId: string) {
    return check(
      await this.db.rpc("acquire_sync_lease", { p_item_id: itemId, p_lease_seconds: LEASE_SECONDS }),
      "acquire_sync_lease"
    ) as boolean;
  }

  async releaseLease(itemId: string) {
    return check(await this.db.rpc("release_sync_lease", { p_item_id: itemId }), "release_sync_lease") as boolean;
  }

  async loadItem(itemId: string): Promise<SyncItemRecord> {
    const row = check(
      await this.db
        .from("plaid_items")
        .select("id, user_id, plaid_item_id, access_token_enc, transactions_cursor, products, institution_name, status")
        .eq("id", itemId)
        .single(),
      "load item"
    ) as {
      id: string;
      user_id: string;
      plaid_item_id: string;
      access_token_enc: string;
      transactions_cursor: string | null;
      products: string[];
      institution_name: string;
      status: string;
    };
    return {
      id: row.id,
      userId: row.user_id,
      plaidItemId: row.plaid_item_id,
      accessToken: decryptToken(fromPgBytea(row.access_token_enc), this.tokenKey, row.plaid_item_id),
      cursor: row.transactions_cursor,
      products: row.products,
      institutionName: row.institution_name,
      status: row.status,
    };
  }

  private async accountIdMap(itemId: string): Promise<Map<string, string>> {
    const rows = check(
      await this.db.from("accounts").select("id, plaid_account_id").eq("item_id", itemId),
      "load accounts"
    ) as { id: string; plaid_account_id: string }[];
    return new Map(rows.map((row) => [row.plaid_account_id, row.id]));
  }

  async upsertAccounts(item: SyncItemRecord, accounts: Plaid.AccountBase[]) {
    if (accounts.length === 0) return;
    const existing = await this.accountIdMap(item.id);
    const now = new Date().toISOString();
    // Only Plaid's columns: my edits (display name, hidden, spending cash) are never overwritten.
    check(
      await this.db.from("accounts").upsert(
        accounts.map((account) => ({
          user_id: item.userId,
          item_id: item.id,
          plaid_account_id: account.account_id,
          name: account.name,
          official_name: account.official_name ?? null,
          mask: account.mask ?? null,
          type: account.type,
          subtype: account.subtype ?? null,
          current_balance: account.balances.current ?? null,
          available_balance: account.balances.available ?? null,
          credit_limit: account.balances.limit ?? null,
          iso_currency_code: account.balances.iso_currency_code ?? "USD",
          updated_at: now,
        })),
        { onConflict: "plaid_account_id" }
      ),
      "upsert accounts"
    );
    // Checking accounts count toward safe to spend by default, set once when first seen.
    const newChecking = accounts
      .filter((a) => !existing.has(a.account_id) && a.type === "depository" && a.subtype === "checking")
      .map((a) => a.account_id);
    if (newChecking.length > 0) {
      check(
        await this.db.from("accounts").update({ is_spending_cash: true }).in("plaid_account_id", newChecking),
        "mark spending cash"
      );
    }
  }

  async applySync(
    itemId: string,
    expectedCursor: string | null,
    nextCursor: string,
    added: ApplyRow[],
    modified: ApplyRow[],
    removed: string[]
  ) {
    const result = check(
      await this.db.rpc("apply_transactions_sync", {
        p_item_id: itemId,
        p_expected_cursor: expectedCursor,
        p_next_cursor: nextCursor,
        p_added: added,
        p_modified: modified,
        p_removed: removed,
      }),
      "apply_transactions_sync"
    ) as { applied: boolean };
    return { applied: result.applied === true };
  }

  async saveLiabilities(item: SyncItemRecord, liabilities: Plaid.LiabilitiesObject) {
    const ids = await this.accountIdMap(item.id);
    const now = new Date().toISOString();
    const rows = (liabilities.credit ?? [])
      .filter((card) => card.account_id && ids.has(card.account_id))
      .map((card) => ({
        account_id: ids.get(card.account_id!)!,
        user_id: item.userId,
        last_statement_balance: card.last_statement_balance,
        last_statement_issue_date: card.last_statement_issue_date,
        minimum_payment_amount: card.minimum_payment_amount,
        next_payment_due_date: card.next_payment_due_date,
        last_payment_amount: card.last_payment_amount,
        last_payment_date: card.last_payment_date,
        is_overdue: card.is_overdue,
        aprs: card.aprs ?? null,
        updated_at: now,
      }));
    if (rows.length > 0) check(await this.db.from("liabilities").upsert(rows, { onConflict: "account_id" }), "upsert liabilities");
  }

  async saveHoldings(item: SyncItemRecord, holdings: Plaid.Holding[], securities: Plaid.Security[]) {
    if (securities.length > 0) {
      check(
        await this.db.from("securities").upsert(
          securities.map((s) => ({
            plaid_security_id: s.security_id,
            ticker: s.ticker_symbol,
            name: s.name,
            type: s.type,
            close_price: s.close_price,
            close_price_as_of: s.close_price_as_of,
          })),
          { onConflict: "plaid_security_id" }
        ),
        "upsert securities"
      );
    }
    const ids = await this.accountIdMap(item.id);
    const accountIds = [...ids.values()];
    // Holdings can disappear (a position sold), so replace this Item's set. The sync lease
    // keeps two runs from interleaving here.
    if (accountIds.length > 0) check(await this.db.from("holdings").delete().in("account_id", accountIds), "clear holdings");
    const rows = holdings
      .filter((h) => ids.has(h.account_id))
      .map((h) => ({
        user_id: item.userId,
        account_id: ids.get(h.account_id)!,
        plaid_security_id: h.security_id,
        quantity: h.quantity,
        cost_basis: h.cost_basis,
        institution_value: h.institution_value,
      }));
    if (rows.length > 0) check(await this.db.from("holdings").insert(rows), "insert holdings");
  }

  async saveRecurring(item: SyncItemRecord, inflow: Plaid.TransactionStream[], outflow: Plaid.TransactionStream[]) {
    const ids = await this.accountIdMap(item.id);
    const now = new Date().toISOString();
    const toRow = (direction: "inflow" | "outflow") => (s: Plaid.TransactionStream) => ({
      user_id: item.userId,
      plaid_stream_id: s.stream_id,
      account_id: ids.get(s.account_id) ?? null,
      direction,
      merchant_name: s.merchant_name,
      description: s.description,
      frequency: s.frequency,
      average_amount: s.average_amount?.amount ?? null,
      last_amount: s.last_amount?.amount ?? null,
      last_date: s.last_date,
      predicted_next_date: s.predicted_next_date ?? null,
      status: s.status,
      is_active: s.is_active,
      pfc_primary: s.personal_finance_category?.primary ?? null,
      plaid_transaction_ids: s.transaction_ids,
      updated_at: now,
    });
    const rows = [...inflow.map(toRow("inflow")), ...outflow.map(toRow("outflow"))];
    // user_status (keep/review) isn't in the payload, so my choice survives the upsert.
    if (rows.length > 0) {
      check(await this.db.from("recurring_streams").upsert(rows, { onConflict: "plaid_stream_id" }), "upsert recurring");
    }
  }

  async markSynced(itemId: string, at: Date, updateStatus: string | undefined, consentExpiresAt: string | null) {
    // The Item's own consent expiry wins every sync: a renewal moves it, and null means none.
    const patch: Record<string, unknown> = { last_synced_at: at.toISOString(), error_code: null, status: "ok", consent_expires_at: consentExpiresAt };
    if (updateStatus === "INITIAL_UPDATE_COMPLETE") patch.initial_update_complete = true;
    if (updateStatus === "HISTORICAL_UPDATE_COMPLETE") {
      patch.initial_update_complete = true;
      patch.historical_update_complete = true;
    }
    // A revoked Item stays revoked even if a straggling sync succeeds.
    check(await this.db.from("plaid_items").update(patch).eq("id", itemId).neq("status", "revoked"), "mark synced");
  }

  async markFailed(itemId: string, code: string | null, needsRepair: boolean) {
    const patch: Record<string, unknown> = { error_code: code };
    if (needsRepair) patch.status = "needs_repair";
    check(await this.db.from("plaid_items").update(patch).eq("id", itemId).neq("status", "revoked"), "mark failed");
  }
}
