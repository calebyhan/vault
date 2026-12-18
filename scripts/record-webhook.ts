// Capture real Plaid Sandbox webhooks (Testing strategy, layer 3; Gate A webhook verification).
//
//   ngrok http 8787                                   # any HTTPS tunnel to this port
//   WEBHOOK_TUNNEL_URL=https://<tunnel> npm run record:webhook
//
// Starts a listener on :8787, creates a Sandbox Item whose webhook points at the tunnel, triggers
// webhooks, verifies every one with vault's own verifier against Plaid's live key, and saves the raw
// bodies, Plaid-Verification JWTs and public keys to src/test/fixtures/plaid/webhooks/ so the
// tests can verify real Plaid signatures offline. Sandbox only, by construction, like record-sandbox.ts.
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { PlaidClient, PlaidEnvironment, type Plaid } from "plaid";
import { verifyPlaidWebhook, type VerificationKey } from "../src/lib/plaid/webhook-verify";
import { findLeaks } from "./fixture-leaks.mjs";

const PORT = 8787;
const OUT = "src/test/fixtures/plaid/webhooks";

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. See the header of scripts/record-webhook.ts.`);
    process.exit(2);
  }
  return value;
}

const tunnel = env("WEBHOOK_TUNNEL_URL").replace(/\/$/, "");
const plaid = new PlaidClient({
  environment: PlaidEnvironment.Sandbox,
  clientId: env("PLAID_CLIENT_ID"),
  secret: env("PLAID_SANDBOX_SECRET"),
  version: "2020-09-14",
});
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Captured = { rawBody: string; jwt: string | null; receivedAt: number };
const received: Captured[] = [];

const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const rawBody = Buffer.concat(chunks).toString("utf8");
    const header = req.headers["plaid-verification"];
    received.push({ rawBody, jwt: typeof header === "string" ? header : null, receivedAt: Date.now() });
    const { webhook_type, webhook_code } = JSON.parse(rawBody || "{}");
    console.log(`  ← ${webhook_type}:${webhook_code}`);
    res.writeHead(200).end();
  });
});

const key = (c: Captured) => {
  const body = JSON.parse(c.rawBody) as { webhook_type: string; webhook_code: string };
  return `${body.webhook_type}:${body.webhook_code}`;
};

async function waitFor(name: string, match: (c: Captured) => boolean, ms = 90_000): Promise<Captured | null> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const hit = received.find(match);
    if (hit) return hit;
    await sleep(500);
  }
  console.log(`  (no ${name} within ${ms / 1000} s)`);
  return null;
}

async function main() {
  await new Promise<void>((resolve) => server.listen(PORT, resolve));
  console.log(`Listening on :${PORT}; Plaid will post to ${tunnel}/api/plaid/webhook`);

  const { public_token } = await plaid.sandbox.createPublicToken({
    institution_id: "ins_109508",
    initial_products: ["transactions"],
    options: { override_username: "user_transactions_dynamic", override_password: "pass_good", webhook: `${tunnel}/api/plaid/webhook` },
  } as Plaid.SandboxPublicTokenCreateRequest);
  const { access_token } = await plaid.item.exchangePublicToken({ public_token });

  const recorded: Record<string, Captured> = {};
  const keep = (name: string, c: Captured | null) => {
    if (c) recorded[name] = c;
  };
  try {
    // Plaid sends SYNC_UPDATES_AVAILABLE only to Items that have called /transactions/sync; before
    // that it sends the legacy INITIAL_UPDATE / HISTORICAL_UPDATE (vault's exchange route syncs at
    // once, and treats both legacy codes as sync triggers too). Keep whichever legacy ones arrive.
    await plaid.transactions.sync({ access_token, count: 1 } as Plaid.TransactionsSyncRequest);
    keep(
      "sync_updates_available",
      await waitFor("SYNC_UPDATES_AVAILABLE", (c) => key(c) === "TRANSACTIONS:SYNC_UPDATES_AVAILABLE")
    );
    keep("initial_update", received.find((c) => key(c) === "TRANSACTIONS:INITIAL_UPDATE") ?? null);
    keep("historical_update", received.find((c) => key(c) === "TRANSACTIONS:HISTORICAL_UPDATE") ?? null);
    for (const code of ["NEW_ACCOUNTS_AVAILABLE", "LOGIN_REPAIRED", "PENDING_EXPIRATION", "USER_PERMISSION_REVOKED"]) {
      try {
        await plaid.sandbox.fireItemWebhook({ access_token, webhook_type: "ITEM", webhook_code: code } as Plaid.SandboxItemFireWebhookRequest);
      } catch (err) {
        // NEW_ACCOUNTS_AVAILABLE needs Account Select v2 on the Link customization in Sandbox.
        console.log(`  fire ${code} refused: ${(err as { body?: { error_code?: string } })?.body?.error_code ?? err}`);
        continue;
      }
      keep(code.toLowerCase(), await waitFor(code, (c) => key(c) === `ITEM:${code}`));
    }
    await plaid.sandbox.resetItemLogin({ access_token });
    keep("error_item_login_required", await waitFor("ITEM:ERROR", (c) => key(c) === "ITEM:ERROR", 30_000));
  } finally {
    await plaid.item.remove({ access_token }).catch(() => undefined);
    server.close();
  }

  // Verify every capture with vault's verifier against Plaid's live key, as the route will.
  const keys: Record<string, VerificationKey> = {};
  const getKey = async (kid: string) => {
    if (!keys[kid]) {
      const { key: k } = await plaid.webhook.getVerificationKey({ key_id: kid });
      keys[kid] = { jwk: { kty: k.kty, crv: k.crv, x: k.x, y: k.y }, expiredAt: k.expired_at ?? null };
    }
    return keys[kid];
  };
  let failed = 0;
  for (const [name, c] of Object.entries(recorded)) {
    const result = await verifyPlaidWebhook({ rawBody: c.rawBody, jwt: c.jwt, nowMs: c.receivedAt, getKey });
    console.log(`${result.ok ? "✓" : "✗"} ${name} verifies${result.ok ? "" : ` (${result.reason})`}`);
    if (!result.ok) failed += 1;
  }
  console.log(`${Object.keys(recorded).length} webhook(s) captured, ${failed} failed verification.`);

  const expected = ["sync_updates_available", "login_repaired", "pending_expiration", "user_permission_revoked"];
  const missing = expected.filter((name) => !recorded[name]);
  if (missing.length > 0) console.log(`missing: ${missing.join(", ")}`);

  if (failed === 0 && missing.length === 0) {
    mkdirSync(OUT, { recursive: true });
    const files = { "webhooks.json": recorded, "keys.json": keys };
    for (const [file, value] of Object.entries(files)) {
      const text = `${JSON.stringify(value, null, 2)}\n`;
      const leaks = findLeaks(text);
      if (leaks.length > 0) throw new Error(`Refusing to write ${file}: ${leaks.map((l) => l.kind).join(", ")}`);
      writeFileSync(join(OUT, file), text);
      console.log(`wrote ${join(OUT, file)}`);
    }
  }
  process.exit(failed === 0 && missing.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("record-webhook failed:", (err as { body?: { error_code?: string } })?.body?.error_code ?? err);
  server.close();
  process.exit(1);
});
