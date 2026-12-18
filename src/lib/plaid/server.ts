import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAppUrl, getTokenEncryptionKey } from "@/lib/env";
import { deliverAlert } from "@/lib/notifications/alerts";
import { createAdminClient } from "@/lib/supabase/server";
import { getPlaidClient } from "./client";
import type { LinkPlaid } from "./link";
import { plaidPort } from "./port";
import { SupabaseSyncStore } from "./store";
import type { SyncDeps, SyncItemRecord } from "./sync";

// Wiring for the Plaid routes: real Plaid, the service-role Supabase client and the token key.

export function webhookUrl(): string {
  return `${getAppUrl()}/api/plaid/webhook`;
}

export function syncStore(db: SupabaseClient = createAdminClient()) {
  return new SupabaseSyncStore(db, getTokenEncryptionKey());
}

export async function alertConnectionBroken(db: SupabaseClient, item: SyncItemRecord, code: string) {
  await deliverAlert(db, {
    userId: item.userId,
    type: "connection_broken",
    dedupeKey: `${item.id}:${code}`,
    title: `${item.institutionName} needs reconnecting`,
    body: `Vault can't reach ${item.institutionName} until you reconnect it.`,
    url: "/accounts",
    payload: { itemId: item.id, institution: item.institutionName, errorCode: code },
  });
}

export function syncDeps(): SyncDeps {
  const db = createAdminClient();
  return {
    store: syncStore(db),
    plaid: plaidPort(getPlaidClient()),
    now: () => Date.now(),
    onNeedsRepair: (item, code) => alertConnectionBroken(db, item, code),
  };
}

export function linkPlaid(): LinkPlaid {
  const client = getPlaidClient();
  return {
    async exchange(publicToken) {
      // Not retried by the SDK: a public token is single-use.
      const res = await client.item.exchangePublicToken({ public_token: publicToken }, { maxRetries: 0 });
      return { accessToken: res.access_token, plaidItemId: res.item_id };
    },
    async getAccounts(accessToken) {
      return (await client.accounts.get({ access_token: accessToken })).accounts;
    },
  };
}
