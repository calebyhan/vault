import type { SupabaseClient } from "@supabase/supabase-js";
import type { Plaid } from "plaid";
import { encryptToken, toPgBytea } from "@/lib/crypto/token";
import { slotDecision } from "./item-guard";
import { plaidErrorSummary } from "./redact";
import type { SyncStore } from "./sync";

// Linking a bank (plan: "Linking a bank", steps 2–5).
//
// The institution isn't known until Link finishes, so the confirmation sheet asks what kind of
// account is being linked: a bank or card (transactions, liabilities if supported) or a
// brokerage (investments only, per the slot plan). Recorded in the plan.

export type LinkKind = "banking" | "investments";

export function productsForKind(kind: LinkKind): string[] {
  return kind === "banking" ? ["transactions", "liabilities"] : ["investments"];
}

type LinkTokenInput =
  | { mode: "new"; kind: LinkKind; userId: string; webhookUrl: string }
  | { mode: "update"; accessToken: string; accountSelection?: boolean; userId: string; webhookUrl: string };

export function linkTokenRequest(input: LinkTokenInput): Plaid.LinkTokenCreateRequest {
  const base = {
    client_name: "Vault",
    language: "en",
    country_codes: ["US"],
    user: { client_user_id: input.userId },
    webhook: input.webhookUrl,
  };

  if (input.mode === "update") {
    // Update mode: the existing access token and no products, so it repairs and never creates an Item.
    return {
      ...base,
      access_token: input.accessToken,
      ...(input.accountSelection ? { update: { account_selection_enabled: true } } : {}),
    } as unknown as Plaid.LinkTokenCreateRequest;
  }

  if (input.kind === "investments") {
    return { ...base, products: ["investments"] } as unknown as Plaid.LinkTokenCreateRequest;
  }
  return {
    ...base,
    products: ["transactions"],
    // Not `products`: Link must never hide a bank just because it lacks liabilities.
    required_if_supported_products: ["liabilities"],
    // Fixed when the Item is created; 730 is the maximum and covers Recurring's 180.
    transactions: { days_requested: 730 },
  } as unknown as Plaid.LinkTokenCreateRequest;
}

export type LinkPlaid = {
  exchange(publicToken: string): Promise<{ accessToken: string; plaidItemId: string }>;
  getAccounts(accessToken: string): Promise<Plaid.AccountBase[]>;
};

export type ExchangeResult =
  | { ok: true; itemId: string }
  | { ok: false; reason: "slots" | "duplicate"; message: string };

const INSERT_ATTEMPTS = 3;

export async function countItems(db: SupabaseClient, userId: string): Promise<number> {
  // Every row, revoked included: removing an Item never frees its slot.
  const { count, error } = await db.from("plaid_items").select("id", { count: "exact", head: true }).eq("user_id", userId);
  if (error) throw new Error(`count items failed: ${error.message}`);
  return count ?? 0;
}

export async function exchangeAndStore(
  deps: { db: SupabaseClient; tokenKey: Buffer; plaid: LinkPlaid; store: Pick<SyncStore, "upsertAccounts">; sleep?: (ms: number) => Promise<void> },
  input: { userId: string; publicToken: string; institutionId: string; institutionName: string; kind: LinkKind }
): Promise<ExchangeResult> {
  const { db, plaid } = deps;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

  // Step 2 again, server-side: the slot budget.
  const decision = slotDecision(await countItems(db, input.userId));
  if (!decision.allowed) return { ok: false, reason: "slots", message: decision.reason! };

  // Step 4: a duplicate public_token is never exchanged, so it never becomes a counted Item.
  const { data: existing, error: existingError } = await db
    .from("plaid_items")
    .select("id")
    .eq("user_id", input.userId)
    .eq("institution_id", input.institutionId)
    .maybeSingle();
  if (existingError) throw new Error(`duplicate check failed: ${existingError.message}`);
  if (existing) {
    return {
      ok: false,
      reason: "duplicate",
      message: `${input.institutionName} is already linked. Use Reconnect on the Accounts tab instead.`,
    };
  }

  // Step 5: exchange, then store the encrypted token before any other Plaid call. From here
  // the Item is real and its slot is spent; losing the token would orphan it, so retry the
  // insert and never re-run Link.
  const { accessToken, plaidItemId } = await plaid.exchange(input.publicToken);
  const row = {
    user_id: input.userId,
    plaid_item_id: plaidItemId,
    institution_id: input.institutionId,
    institution_name: input.institutionName,
    access_token_enc: toPgBytea(encryptToken(accessToken, deps.tokenKey, plaidItemId)),
    products: productsForKind(input.kind),
  };

  let itemId: string | null = null;
  for (let attempt = 1; attempt <= INSERT_ATTEMPTS && !itemId; attempt++) {
    const { data, error } = await db.from("plaid_items").insert(row).select("id").single();
    if (!error) {
      itemId = (data as { id: string }).id;
      break;
    }
    if (error.code === "23505") {
      // Lost a race with another tab linking the same bank: the database guard held.
      console.error("[link] duplicate institution at insert; Item exchanged but not stored", { plaidItemId });
      return { ok: false, reason: "duplicate", message: `${input.institutionName} is already linked.` };
    }
    console.error("[link] storing the new Item failed", { attempt, plaidItemId, code: error.code, message: error.message });
    if (attempt < INSERT_ATTEMPTS) await sleep(500 * attempt);
  }
  if (!itemId) throw new Error(`Could not store Item ${plaidItemId} after ${INSERT_ATTEMPTS} attempts`);

  try {
    await deps.store.upsertAccounts(
      {
        id: itemId,
        userId: input.userId,
        plaidItemId,
        accessToken,
        cursor: null,
        products: row.products,
        institutionName: input.institutionName,
        status: "ok",
      },
      await plaid.getAccounts(accessToken)
    );
  } catch (err) {
    // The Item is stored; the first sync refreshes accounts anyway.
    console.error("[link] initial accounts fetch failed", { itemId, ...plaidErrorSummary(err) });
  }

  return { ok: true, itemId };
}
