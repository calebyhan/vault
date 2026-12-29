import "server-only";
import { PlaidClient, PlaidEnvironment } from "plaid";
import { getPlaidClientId, getPlaidEnv, getPlaidSecret } from "@/lib/env";
import { cachedKeyLookup } from "./webhook-keys";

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

export const getWebhookVerificationKey = cachedKeyLookup(async (kid) => {
  const { key } = await getPlaidClient().webhook.getVerificationKey({ key_id: kid });
  return key ? { jwk: { kty: key.kty, crv: key.crv, x: key.x, y: key.y }, expiredAt: key.expired_at ?? null } : null;
});
