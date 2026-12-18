// "Sync now" asks Plaid to check the bank (/transactions/refresh, in the Trial bundle) at most
// once an hour per Item (plaid_items.refresh_requested_at). Inside the cooldown it only re-runs
// syncItem for whatever Plaid already has.

export const REFRESH_COOLDOWN_MS = 60 * 60 * 1000;

export function shouldRequestRefresh(refreshRequestedAt: string | null, products: string[], nowMs: number): boolean {
  if (!products.includes("transactions")) return false;
  if (!refreshRequestedAt) return true;
  return nowMs - Date.parse(refreshRequestedAt) >= REFRESH_COOLDOWN_MS;
}
