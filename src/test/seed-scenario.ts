import type { SupabaseClient } from "@supabase/supabase-js";
import type { Scenario } from "./scenario";

// Writes the synthetic "college student's two months" scenario into a local Supabase for one user,
// so integration and E2E tests see the same data the finance unit tests do. Transaction and stream
// ids from the scenario become their Plaid ids; accounts get database ids (returned in `accountIds`).
// Never run against a hosted project (callers use localAdmin(), which refuses one).

const INSTITUTIONS: Record<string, { name: string; institutionId: string; products: string[] }> = {
  "item-chase": { name: "Chase", institutionId: "ins_scenario_chase", products: ["transactions", "liabilities"] },
  "item-amex": { name: "American Express", institutionId: "ins_scenario_amex", products: ["transactions", "liabilities"] },
  "item-fidelity": { name: "Fidelity", institutionId: "ins_scenario_fidelity", products: ["investments"] },
};

const dollars = (cents: number | null) => (cents === null ? null : (cents / 100).toFixed(2));

function must<T>(what: string, result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(`seed scenario (${what}): ${result.error.message}`);
  return result.data as T;
}

export async function seedScenario(db: SupabaseClient, userId: string, scenario: Scenario, opts: { itemPrefix?: string } = {}) {
  const prefix = opts.itemPrefix ?? userId;
  const itemIds = new Map<string, string>();
  for (const key of [...new Set(scenario.accounts.map((a) => a.itemId))]) {
    const inst = INSTITUTIONS[key];
    const row = must(
      `item ${key}`,
      await db
        .from("plaid_items")
        .insert(
          {
            user_id: userId,
            plaid_item_id: `${prefix}-${key}`,
            institution_id: inst.institutionId,
            institution_name: inst.name,
            access_token_enc: "\\x00", // placeholder; never decrypted by tests that seed this
            products: inst.products,
            initial_update_complete: true,
            historical_update_complete: true,
            last_synced_at: scenario.now.toISOString(),
          },
          { defaultToNull: false }
        )
        .select("id")
        .single()
    ) as { id: string };
    itemIds.set(key, row.id);
  }

  const accountIds = new Map<string, string>();
  for (const a of scenario.accounts) {
    const row = must(
      `account ${a.id}`,
      await db
        .from("accounts")
        .insert({
          user_id: userId,
          item_id: itemIds.get(a.itemId),
          plaid_account_id: `${prefix}-${a.id}`,
          name: a.name,
          mask: a.mask,
          type: a.type,
          subtype: a.subtype,
          current_balance: dollars(a.currentCents),
          available_balance: dollars(a.availableCents),
          credit_limit: dollars(a.limitCents),
          hidden: a.hidden,
          is_spending_cash: a.isSpendingCash,
        })
        .select("id")
        .single()
    ) as { id: string };
    accountIds.set(a.id, row.id);
  }

  must(
    "transactions",
    await db.from("transactions").insert(
      scenario.txs.map((t) => ({
        user_id: userId,
        account_id: accountIds.get(t.accountId),
        plaid_transaction_id: `${prefix}-${t.id}`,
        pending_transaction_id: t.pendingTransactionId ? `${prefix}-${t.pendingTransactionId}` : null,
        pending: t.pending,
        date: t.date,
        authorized_date: t.authorizedDate,
        amount: dollars(t.amountCents),
        name: t.name,
        merchant_name: t.merchantName,
        merchant_key: t.merchantKey,
        pfc_primary: t.category,
        pfc_detailed: t.spendingGroup === "GROCERIES" ? "FOOD_AND_DRINK_GROCERIES" : null,
        pfc_confidence: "HIGH",
        income_override: t.incomeOverride,
        spending_override: t.spendingOverride,
        created_at: t.createdAt,
      }))
    )
  );

  must(
    "streams",
    await db.from("recurring_streams").insert(
      scenario.streams.map((s) => ({
        user_id: userId,
        plaid_stream_id: `${prefix}-${s.id}`,
        account_id: s.accountId ? accountIds.get(s.accountId) : null,
        direction: s.direction,
        merchant_name: s.merchantName,
        description: s.description,
        frequency: s.frequency,
        average_amount: dollars(s.averageCents),
        last_amount: dollars(s.lastCents),
        last_date: s.lastDate,
        predicted_next_date: s.predictedNextDate,
        status: "MATURE",
        is_active: s.isActive,
        pfc_primary: s.pfcPrimary,
        plaid_transaction_ids: s.transactionIds.map((id) => `${prefix}-${id}`),
        user_status: s.userStatus,
      }))
    )
  );

  must(
    "liabilities",
    await db.from("liabilities").insert(
      scenario.liabilities.map((l) => ({
        user_id: userId,
        account_id: accountIds.get(l.accountId),
        last_statement_balance: dollars(l.lastStatementBalanceCents),
        last_statement_issue_date: l.lastStatementIssueDate,
        minimum_payment_amount: dollars(l.minimumPaymentCents),
        next_payment_due_date: l.nextPaymentDueDate,
        last_payment_amount: dollars(l.lastPaymentCents),
        last_payment_date: l.lastPaymentDate,
        is_overdue: l.isOverdue,
      }))
    )
  );

  return { itemIds, accountIds, txId: (id: string) => `${prefix}-${id}` };
}
