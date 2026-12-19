import { describe, expect, it } from "vitest";
import { planWebhook } from "../webhooks";

const item = "item-sandbox-1";

describe("planWebhook", () => {
  it("syncs on SYNC_UPDATES_AVAILABLE and records the update flags", () => {
    expect(
      planWebhook({
        webhook_type: "TRANSACTIONS",
        webhook_code: "SYNC_UPDATES_AVAILABLE",
        item_id: item,
        initial_update_complete: true,
        historical_update_complete: true,
      })
    ).toEqual({
      plaidItemId: item,
      patch: { initial_update_complete: true, historical_update_complete: true },
      sync: true,
    });
  });

  it("does not un-set a completed historical update", () => {
    const plan = planWebhook({
      webhook_type: "TRANSACTIONS",
      webhook_code: "SYNC_UPDATES_AVAILABLE",
      item_id: item,
      initial_update_complete: true,
      historical_update_complete: false,
    });
    expect(plan?.patch).toEqual({ initial_update_complete: true });
  });

  it.each([
    ["TRANSACTIONS", "RECURRING_TRANSACTIONS_UPDATE"],
    ["HOLDINGS", "DEFAULT_UPDATE"],
    ["INVESTMENTS_TRANSACTIONS", "DEFAULT_UPDATE"],
    ["LIABILITIES", "DEFAULT_UPDATE"],
  ])("%s %s refreshes the Item through syncItem", (type, code) => {
    expect(planWebhook({ webhook_type: type, webhook_code: code, item_id: item })).toEqual({ plaidItemId: item, sync: true });
  });

  it("marks the Item for repair on ITEM ERROR with a login error", () => {
    expect(
      planWebhook({
        webhook_type: "ITEM",
        webhook_code: "ERROR",
        item_id: item,
        error: { error_type: "ITEM_ERROR", error_code: "ITEM_LOGIN_REQUIRED", error_message: "login required" },
      })
    ).toEqual({ plaidItemId: item, repair: "ITEM_LOGIN_REQUIRED" });
  });

  it("records a non-repair ITEM ERROR without asking for repair", () => {
    expect(
      planWebhook({
        webhook_type: "ITEM",
        webhook_code: "ERROR",
        item_id: item,
        error: { error_type: "API_ERROR", error_code: "INTERNAL_SERVER_ERROR", error_message: "x" },
      })
    ).toEqual({ plaidItemId: item, patch: { error_code: "INTERNAL_SERVER_ERROR" } });
  });

  it.each(["PENDING_DISCONNECT", "PENDING_EXPIRATION", "USER_PERMISSION_REVOKED", "USER_ACCOUNT_REVOKED"])(
    "asks for repair on ITEM %s",
    (code) => {
      expect(planWebhook({ webhook_type: "ITEM", webhook_code: code, item_id: item })).toEqual({ plaidItemId: item, repair: code });
    }
  );

  it("stores the new date from CONSENT_UPDATED without marking anything broken", () => {
    expect(
      planWebhook({ webhook_type: "ITEM", webhook_code: "CONSENT_UPDATED", item_id: item, consent_expiration_time: "2027-12-18T00:00:00Z" })
    ).toEqual({ plaidItemId: item, patch: { consent_expires_at: "2027-12-18T00:00:00Z" } });
    expect(planWebhook({ webhook_type: "ITEM", webhook_code: "CONSENT_UPDATED", item_id: item })).toBeNull();
  });

  it("clears the repair state on LOGIN_REPAIRED and syncs", () => {
    expect(planWebhook({ webhook_type: "ITEM", webhook_code: "LOGIN_REPAIRED", item_id: item })).toEqual({
      plaidItemId: item,
      patch: { status: "ok", error_code: null },
      sync: true,
    });
  });

  it("flags NEW_ACCOUNTS_AVAILABLE for the accounts tab", () => {
    expect(planWebhook({ webhook_type: "ITEM", webhook_code: "NEW_ACCOUNTS_AVAILABLE", item_id: item })).toEqual({
      plaidItemId: item,
      patch: { new_accounts_available: true },
    });
  });

  it("ignores webhooks it doesn't act on", () => {
    expect(planWebhook({ webhook_type: "ITEM", webhook_code: "WEBHOOK_UPDATE_ACKNOWLEDGED", item_id: item })).toBeNull();
    expect(planWebhook({ webhook_type: "AUTH", webhook_code: "DEFAULT_UPDATE", item_id: item })).toBeNull();
  });

  it("rejects bodies that aren't Plaid webhooks", () => {
    expect(() => planWebhook({ hello: "world" })).toThrow();
    expect(() => planWebhook({ webhook_type: "ITEM", webhook_code: "ERROR" })).toThrow();
  });
});
