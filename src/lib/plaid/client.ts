import "server-only";
import { PlaidClient, PlaidEnvironment } from "plaid";
import { getPlaidClientId, getPlaidEnv, getPlaidSecret } from "@/lib/env";
import type { VerificationKey } from "./webhook-verify";

// Server-only: importing this from a client component fails the build (Gate A).
// getPlaidEnv() refuses production anywhere but Vercel's production environment.

let cached: PlaidClient | null = null;

export function getPlaidClient(): PlaidClient {
  if (!cached) {
    cached = new PlaidClient({
      environment: getPlaidEnv() === "production" ? PlaidEnvironment.Production : PlaidEnvironment.Sandbox,
      clientId: getPlaidClientId(),
      secret: getPlaidSecret(),
      version: "2020-09-14",
      maxRetries: 2,
      timeoutInSeconds: 60,
    });
  }
  return cached;
}

// Webhook verification keys, cached per key id for a day. A key Plaid has expired is refetched
// so its expired_at is seen.
const KEY_TTL_MS = 24 * 60 * 60 * 1000;
const keyCache = new Map<string, { key: VerificationKey; fetchedAt: number }>();

export async function getWebhookVerificationKey(kid: string): Promise<VerificationKey | null> {
  const hit = keyCache.get(kid);
  if (hit && Date.now() - hit.fetchedAt < KEY_TTL_MS) return hit.key;
  const { key } = await getPlaidClient().webhook.getVerificationKey({ key_id: kid });
  if (!key) return null;
  const value: VerificationKey = {
    jwk: { kty: key.kty, crv: key.crv, x: key.x, y: key.y },
    expiredAt: key.expired_at ?? null,
  };
  keyCache.set(kid, { key: value, fetchedAt: Date.now() });
  return value;
}
