import type { VerificationKey } from "./webhook-verify";

// Webhook verification keys, cached per key id for a day. A key Plaid has expired is refetched
// so its expired_at is seen. The webhook route is public and the key id comes from the unverified
// JWT, so lookups are limited: made-up ids can't spend Plaid's rate limit. A real webhook refused
// during a burst isn't lost, because Plaid retries it and the daily snapshot syncs every Item.

export const KEY_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_LOOKUPS_PER_MINUTE = 10;
const MINUTE_MS = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type FetchKey = (kid: string) => Promise<VerificationKey | null>;

export function cachedKeyLookup(fetchKey: FetchKey, now: () => number = Date.now): FetchKey {
  const cache = new Map<string, { key: VerificationKey; fetchedAt: number }>();
  let lookups: number[] = [];

  return async (kid) => {
    const hit = cache.get(kid);
    if (hit && now() - hit.fetchedAt < KEY_TTL_MS) return hit.key;
    if (!UUID.test(kid)) return null;

    lookups = lookups.filter((at) => now() - at < MINUTE_MS);
    if (lookups.length >= MAX_LOOKUPS_PER_MINUTE) throw new Error("Too many webhook key lookups");
    lookups.push(now());

    const key = await fetchKey(kid);
    if (key) cache.set(kid, { key, fetchedAt: now() });
    return key;
  };
}
