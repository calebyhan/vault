// Signs Plaid-style webhook JWTs with a throwaway P-256 key, for tests.
import { createHash, generateKeyPairSync, sign, type JsonWebKey, type KeyObject } from "node:crypto";
import type { VerificationKey } from "@/lib/plaid/webhook-verify";

export const testKeys = generateKeyPairSync("ec", { namedCurve: "P-256" });
export const otherKeys = generateKeyPairSync("ec", { namedCurve: "P-256" });
export const testJwk = testKeys.publicKey.export({ format: "jwk" }) as JsonWebKey;

const b64u = (v: Buffer | string) => Buffer.from(v).toString("base64url");

export function signWebhook(
  body: string,
  opts: { iatMs: number; alg?: string; kid?: string; key?: KeyObject; hash?: string }
): string {
  const header = b64u(JSON.stringify({ alg: opts.alg ?? "ES256", kid: opts.kid ?? "kid-1", typ: "JWT" }));
  const payload = b64u(
    JSON.stringify({
      iat: Math.floor(opts.iatMs / 1000),
      request_body_sha256: opts.hash ?? createHash("sha256").update(body).digest("hex"),
    })
  );
  const sig = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key: opts.key ?? testKeys.privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${b64u(sig)}`;
}

export const testGetKey = async (kid: string): Promise<VerificationKey | null> =>
  kid === "kid-1" ? { jwk: testJwk, expiredAt: null } : null;
