import { createHash, generateKeyPairSync, sign, type JsonWebKey, type KeyObject } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyPlaidWebhook, type VerificationKey } from "../webhook-verify";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const other = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = publicKey.export({ format: "jwk" }) as JsonWebKey;

const NOW = Date.parse("2026-12-18T12:00:00Z");
const BODY = JSON.stringify(
  { webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: "item-sandbox-1" },
  null,
  2
);

const b64u = (v: Buffer | string) => Buffer.from(v).toString("base64url");

function makeJwt(opts: {
  body?: string;
  iatMs?: number;
  alg?: string;
  kid?: string;
  key?: KeyObject;
  hash?: string;
} = {}) {
  const header = b64u(JSON.stringify({ alg: opts.alg ?? "ES256", kid: opts.kid ?? "kid-1", typ: "JWT" }));
  const payload = b64u(
    JSON.stringify({
      iat: Math.floor((opts.iatMs ?? NOW) / 1000),
      request_body_sha256: opts.hash ?? createHash("sha256").update(opts.body ?? BODY).digest("hex"),
    })
  );
  const sig = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key: opts.key ?? privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${b64u(sig)}`;
}

const keys: Record<string, VerificationKey> = {
  "kid-1": { jwk, expiredAt: null },
  "kid-expired": { jwk, expiredAt: NOW / 1000 - 60 },
};
const getKey = async (kid: string) => keys[kid] ?? null;

describe("verifyPlaidWebhook", () => {
  it("accepts a valid webhook", async () => {
    await expect(verifyPlaidWebhook({ rawBody: BODY, jwt: makeJwt(), nowMs: NOW, getKey })).resolves.toEqual({ ok: true });
  });

  it("accepts one up to 5 minutes old", async () => {
    const jwt = makeJwt({ iatMs: NOW - 5 * 60_000 + 1000 });
    await expect(verifyPlaidWebhook({ rawBody: BODY, jwt, nowMs: NOW, getKey })).resolves.toEqual({ ok: true });
  });

  it.each([
    ["no header", null, BODY, "missing"],
    ["garbage", "not.a.jwt", BODY, "malformed"],
    ["two segments", "a.b", BODY, "malformed"],
  ])("rejects %s", async (_label, jwt, body, reason) => {
    const result = await verifyPlaidWebhook({ rawBody: body, jwt, nowMs: NOW, getKey });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining(reason) });
  });

  it("rejects any alg but ES256", async () => {
    const result = await verifyPlaidWebhook({ rawBody: BODY, jwt: makeJwt({ alg: "none" }), nowMs: NOW, getKey });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("alg") });
  });

  it("rejects an unknown key id", async () => {
    const result = await verifyPlaidWebhook({ rawBody: BODY, jwt: makeJwt({ kid: "kid-x" }), nowMs: NOW, getKey });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("key") });
  });

  it("says which Plaid error broke the key lookup, so a bad Production key shows in the logs", async () => {
    const failing = async () => {
      throw Object.assign(new Error("Plaid error"), {
        statusCode: 400,
        body: { error_type: "INVALID_INPUT", error_code: "INVALID_API_KEYS", error_message: "invalid client_id or secret provided" },
      });
    };
    const result = await verifyPlaidWebhook({ rawBody: BODY, jwt: makeJwt(), nowMs: NOW, getKey: failing });
    expect(result).toEqual({ ok: false, reason: "verification key lookup failed (INVALID_API_KEYS)" });

    const plain = await verifyPlaidWebhook({ rawBody: BODY, jwt: makeJwt(), nowMs: NOW, getKey: async () => Promise.reject(new Error("socket hang up")) });
    expect(plain).toEqual({ ok: false, reason: "verification key lookup failed" });
  });

  it("rejects an expired key", async () => {
    const result = await verifyPlaidWebhook({ rawBody: BODY, jwt: makeJwt({ kid: "kid-expired" }), nowMs: NOW, getKey });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("expired") });
  });

  it("rejects a signature from the wrong key", async () => {
    const result = await verifyPlaidWebhook({
      rawBody: BODY,
      jwt: makeJwt({ key: other.privateKey }),
      nowMs: NOW,
      getKey,
    });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("signature") });
  });

  it("rejects a body that doesn't match request_body_sha256, even by whitespace", async () => {
    const tampered = BODY.replace("item-sandbox-1", "item-sandbox-2");
    const reformatted = JSON.stringify(JSON.parse(BODY));
    for (const body of [tampered, reformatted]) {
      const result = await verifyPlaidWebhook({ rawBody: body, jwt: makeJwt(), nowMs: NOW, getKey });
      expect(result).toEqual({ ok: false, reason: expect.stringContaining("body") });
    }
  });

  it("rejects a webhook older than 5 minutes", async () => {
    const jwt = makeJwt({ iatMs: NOW - 5 * 60_000 - 1000 });
    const result = await verifyPlaidWebhook({ rawBody: BODY, jwt, nowMs: NOW, getKey });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("old") });
  });

  it("rejects an iat far in the future", async () => {
    const jwt = makeJwt({ iatMs: NOW + 10 * 60_000 });
    const result = await verifyPlaidWebhook({ rawBody: BODY, jwt, nowMs: NOW, getKey });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("future") });
  });

  it("never throws when key lookup fails", async () => {
    const result = await verifyPlaidWebhook({
      rawBody: BODY,
      jwt: makeJwt(),
      nowMs: NOW,
      getKey: async () => {
        throw new Error("network down");
      },
    });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("key") });
  });
});
