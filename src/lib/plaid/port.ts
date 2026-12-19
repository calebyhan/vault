import type { Plaid, PlaidClient } from "plaid";
import type { PlaidPort } from "./sync";

// The sync engine's view of Plaid, backed by the real SDK. Kept free of `server-only` so the
// Sandbox recording script can use it too; app code gets the client from ./client.ts.

export function plaidPort(client: PlaidClient): PlaidPort {
  return {
    async getAccounts(accessToken) {
      const { accounts, item } = await client.accounts.get({ access_token: accessToken });
      return { accounts, consentExpiresAt: item.consent_expiration_time ?? null };
    },
    async syncTransactions(accessToken, cursor, count) {
      return client.transactions.sync({
        access_token: accessToken,
        ...(cursor ? { cursor } : {}),
        count,
        options: { include_personal_finance_category: true },
      } as Plaid.TransactionsSyncRequest);
    },
    async getLiabilities(accessToken) {
      return (await client.liabilities.get({ access_token: accessToken })).liabilities;
    },
    async getHoldings(accessToken) {
      const { holdings, securities } = await client.investments.getHoldings({ access_token: accessToken });
      return { holdings, securities };
    },
    async getRecurring(accessToken) {
      const { inflow_streams, outflow_streams } = await client.transactions.getRecurring({ access_token: accessToken });
      return { inflow_streams, outflow_streams };
    },
  };
}
