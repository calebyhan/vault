import { createHash, createPublicKey, timingSafeEqual, verify, type JsonWebKey } from "node:crypto";
import { plaidErrorSummary } from "./redact";

// Plaid webhook verification (docs: /api/webhooks/webhook-verification, checked Dec 18, 2026):
// 1. read the Plaid-Verification JWT; 2. require alg ES256 and take kid; 3. fetch the key with
// /webhook_verification_key/get; 4. verify the signature; 5. reject if iat is over 5 minutes old;
// 6. compare SHA-256 of the raw body to request_body_sha256 in constant time.
// Pure: the key lookup and the clock are injected. Never throws; returns a reason instead.

const MAX_AGE_MS = 5 * 60_000;
const MAX_FUTURE_SKEW_MS = 5 * 60_000;

export type VerificationKey = { jwk: JsonWebKey; expiredAt: number | null };
export type VerifyResult = { ok: true } | { ok: false; reason: string };

function decodeSegment(segment: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

export async function verifyPlaidWebhook(input: {
  rawBody: string;
  jwt: string | null;
  nowMs: number;
  getKey: (kid: string) => Promise<VerificationKey | null>;
}): Promise<VerifyResult> {
  const { rawBody, jwt, nowMs, getKey } = input;
  if (!jwt) return { ok: false, reason: "missing Plaid-Verification header" };

  const parts = jwt.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed JWT" };
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = decodeSegment(headerPart);
  const payload = decodeSegment(payloadPart);
  if (!header || !payload) return { ok: false, reason: "malformed JWT" };
  if (header.alg !== "ES256") return { ok: false, reason: `unexpected alg ${String(header.alg)}` };
  if (typeof header.kid !== "string") return { ok: false, reason: "malformed JWT (no kid)" };

  let key: VerificationKey | null;
  try {
    key = await getKey(header.kid);
  } catch (err) {
    // Keep Plaid's code (e.g. INVALID_API_KEYS) so a key problem is visible in the route's log.
    const code = plaidErrorSummary(err).code;
    return { ok: false, reason: code ? `verification key lookup failed (${code})` : "verification key lookup failed" };
  }
  if (!key) return { ok: false, reason: "unknown verification key" };
  if (key.expiredAt !== null) return { ok: false, reason: "verification key expired" };

  let signatureOk = false;
  try {
    const { kty, crv, x, y } = key.jwk;
    const publicKey = createPublicKey({ key: { kty, crv, x, y }, format: "jwk" });
    signatureOk = verify(
      "sha256",
      Buffer.from(`${headerPart}.${payloadPart}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signaturePart, "base64url")
    );
  } catch {
    signatureOk = false;
  }
  if (!signatureOk) return { ok: false, reason: "bad signature" };

  if (typeof payload.iat !== "number") return { ok: false, reason: "malformed JWT (no iat)" };
  const issuedAtMs = payload.iat * 1000;
  if (nowMs - issuedAtMs > MAX_AGE_MS) return { ok: false, reason: "webhook too old" };
  if (issuedAtMs - nowMs > MAX_FUTURE_SKEW_MS) return { ok: false, reason: "iat in the future" };

  const claimed = typeof payload.request_body_sha256 === "string" ? payload.request_body_sha256 : "";
  const actual = createHash("sha256").update(rawBody, "utf8").digest("hex");
  const claimedBuf = Buffer.from(claimed, "utf8");
  const actualBuf = Buffer.from(actual, "utf8");
  if (claimedBuf.length !== actualBuf.length || !timingSafeEqual(claimedBuf, actualBuf)) {
    return { ok: false, reason: "body hash mismatch" };
  }

  return { ok: true };
}
