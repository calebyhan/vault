import { z } from "zod";
import { REPAIR_CODES } from "./sync";

// What each Plaid webhook means for vault (plan: "Webhooks handled"). Pure: the route verifies
// the JWT first, then runs this plan.

const WebhookBody = z.object({
  webhook_type: z.string().min(1),
  webhook_code: z.string().min(1),
  item_id: z.string().min(1),
  error: z.object({ error_code: z.string() }).nullish(),
  initial_update_complete: z.boolean().optional(),
  historical_update_complete: z.boolean().optional(),
  consent_expiration_time: z.string().nullish(),
});

export type ItemPatch = Partial<{
  status: "ok";
  error_code: string | null;
  initial_update_complete: true;
  historical_update_complete: true;
  new_accounts_available: true;
  consent_expires_at: string;
}>;

export type WebhookPlan = {
  plaidItemId: string;
  patch?: ItemPatch;
  sync?: true;
  repair?: string;
};

const ITEM_REPAIR_CODES = new Set(["PENDING_DISCONNECT", "PENDING_EXPIRATION", "USER_PERMISSION_REVOKED", "USER_ACCOUNT_REVOKED"]);
const SYNC_TRIGGERS = new Set([
  "TRANSACTIONS:RECURRING_TRANSACTIONS_UPDATE",
  "TRANSACTIONS:DEFAULT_UPDATE",
  "TRANSACTIONS:INITIAL_UPDATE",
  "TRANSACTIONS:HISTORICAL_UPDATE",
  "HOLDINGS:DEFAULT_UPDATE",
  "INVESTMENTS_TRANSACTIONS:DEFAULT_UPDATE",
  "LIABILITIES:DEFAULT_UPDATE",
]);

/** Throws on a body that isn't a Plaid webhook; returns null for webhooks vault ignores. */
export function planWebhook(raw: unknown): WebhookPlan | null {
  const body = WebhookBody.parse(raw);
  const plaidItemId = body.item_id;
  const key = `${body.webhook_type}:${body.webhook_code}`;

  if (key === "TRANSACTIONS:SYNC_UPDATES_AVAILABLE") {
    const patch: ItemPatch = {};
    if (body.initial_update_complete) patch.initial_update_complete = true;
    if (body.historical_update_complete) patch.historical_update_complete = true;
    return Object.keys(patch).length > 0 ? { plaidItemId, patch, sync: true } : { plaidItemId, sync: true };
  }

  if (SYNC_TRIGGERS.has(key)) return { plaidItemId, sync: true };

  if (body.webhook_type === "ITEM") {
    switch (body.webhook_code) {
      case "ERROR": {
        const code = body.error?.error_code ?? "ITEM_ERROR";
        return REPAIR_CODES.has(code) ? { plaidItemId, repair: code } : { plaidItemId, patch: { error_code: code } };
      }
      case "LOGIN_REPAIRED":
        return { plaidItemId, patch: { status: "ok", error_code: null }, sync: true };
      case "NEW_ACCOUNTS_AVAILABLE":
        return { plaidItemId, patch: { new_accounts_available: true } };
      case "CONSENT_UPDATED":
        // The user changed how long the bank shares data; nothing is broken, only the date moves.
        return body.consent_expiration_time ? { plaidItemId, patch: { consent_expires_at: body.consent_expiration_time } } : null;
      default:
        if (ITEM_REPAIR_CODES.has(body.webhook_code)) {
          // PENDING_EXPIRATION carries consent_expiration_time; store it in plaid_items.consent_expires_at.
          const consent = body.consent_expiration_time;
          return consent ? { plaidItemId, repair: body.webhook_code, patch: { consent_expires_at: consent } } : { plaidItemId, repair: body.webhook_code };
        }
    }
  }

  return null;
}
