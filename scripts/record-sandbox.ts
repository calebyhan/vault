// Live Plaid Sandbox flows (Testing strategy, layer 3).
//
//   npm run record:sandbox            check mode: run every flow, assert the behavior vault relies on
//   npm run record:sandbox -- --write  also save the responses under src/test/fixtures/plaid/sandbox/
//
// Sandbox only, by construction: the client is pinned to PlaidEnvironment.Sandbox and reads
// PLAID_SANDBOX_SECRET, never PLAID_SECRET. Sandbox data is fake, so committing it is safe
// (Rule zero); the fixture leak check still runs on everything written.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PlaidClient, PlaidEnvironment, type Plaid } from "plaid";
import { findLeaks } from "./fixture-leaks.mjs";

const WRITE = process.argv.includes("--write");
const OUT = "src/test/fixtures/plaid/sandbox";
const INSTITUTION = "ins_109508"; // First Platypus Bank, non-OAuth
const DYNAMIC_USER = "user_transactions_dynamic";

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. Put the Sandbox client id and secret in .env.local (git-ignored).`);
    process.exit(2);
  }
  return value;
}

function newClient() {
  return new PlaidClient({
    environment: PlaidEnvironment.Sandbox,
    clientId: env("PLAID_CLIENT_ID"),
    secret: env("PLAID_SANDBOX_SECRET"),
    version: "2020-09-14",
  });
}

const plaid = newClient();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const checks: { name: string; ok: boolean; detail?: string }[] = [];
const fixtures: Record<string, unknown> = {};
const tokens: string[] = [];

function check(name: string, ok: boolean, detail?: string) {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

function codeOf(err: unknown): string | null {
  const body = (err as { body?: { error_code?: string } })?.body;
  return body?.error_code ?? null;
}

async function newItem(username: string): Promise<string> {
  const { public_token } = await plaid.sandbox.createPublicToken({
    institution_id: INSTITUTION,
    initial_products: ["transactions"],
    options: {
      override_username: username,
      override_password: "pass_good",
      // Plaid tries to deliver webhooks here; nothing listens, which is fine for Sandbox.
      webhook: "https://example.invalid/api/plaid/webhook",
      transactions: { days_requested: 730 },
    },
  } as Plaid.SandboxPublicTokenCreateRequest);
  const { access_token } = await plaid.item.exchangePublicToken({ public_token });
  tokens.push(access_token);
  return access_token;
}

type Recorded = { request_cursor: string; response: Plaid.TransactionsSyncResponse };

async function syncAll(token: string, cursor: string, count: number, client = plaid) {
  const pages: Recorded[] = [];
  for (;;) {
    const response = await client.transactions.sync({
      access_token: token,
      ...(cursor ? { cursor } : {}),
      count,
      options: { include_personal_finance_category: true },
    } as Plaid.TransactionsSyncRequest);
    pages.push({ request_cursor: cursor, response });
    cursor = response.next_cursor;
    if (!response.has_more) return { pages, cursor };
  }
}

/** Sandbox prepares transactions asynchronously; poll until the first full pull has data. */
async function waitForBackfill(token: string) {
  let cursor = "";
  const pages: Recorded[] = [];
  for (let attempt = 0; attempt < 45; attempt++) {
    const result = await syncAll(token, cursor, 100);
    pages.push(...result.pages);
    cursor = result.cursor;
    if (pages.some((p) => p.response.added.length > 0)) return { pages, cursor };
    await sleep(2000);
  }
  throw new Error("Sandbox never returned transactions");
}

async function waitForChanges(token: string, cursor: string) {
  for (let attempt = 0; attempt < 45; attempt++) {
    const result = await syncAll(token, cursor, 100);
    const changed = result.pages.some((p) => p.response.added.length + p.response.modified.length + p.response.removed.length > 0);
    if (changed) return result;
    await sleep(2000);
  }
  return null;
}

async function main() {
  console.log(`Plaid Sandbox ${WRITE ? "(recording fixtures)" : "(check only)"}`);

  // 1. Backfill on the dynamic user.
  const token = await newItem(DYNAMIC_USER);
  const { accounts } = await plaid.accounts.get({ access_token: token });
  fixtures.accounts = accounts;
  check("accounts returned", accounts.length > 0, `${accounts.length} accounts`);

  const backfill = await waitForBackfill(token);
  fixtures.backfill = backfill.pages;
  const added = backfill.pages.flatMap((p) => p.response.added);
  check("backfill spans several pages at count=100", backfill.pages.length > 1, `${backfill.pages.length} pages`);
  check("backfill has pending transactions", added.some((t) => t.pending));
  check("transactions carry personal_finance_category", added.every((t) => !!t.personal_finance_category?.primary));

  // 2. /transactions/refresh on the dynamic user: pending → posted and new charges.
  await plaid.transactions.refresh({ access_token: token });
  const update = await waitForChanges(token, backfill.cursor);
  check("refresh produces changes", update !== null);
  if (update) {
    fixtures.update = update.pages;
    const removed = new Set(update.pages.flatMap((p) => p.response.removed.map((r) => r.transaction_id)));
    const posted = update.pages.flatMap((p) => p.response.added).filter((t) => t.pending_transaction_id && removed.has(t.pending_transaction_id));
    check("a pending charge posts with pending_transaction_id and its pending row is removed", posted.length > 0, `${posted.length} posted`);
  }

  // 3. Recurring streams.
  let recurring: Plaid.TransactionsRecurringGetResponse | null = null;
  for (let attempt = 0; attempt < 20 && !recurring; attempt++) {
    try {
      recurring = await plaid.transactions.getRecurring({ access_token: token });
    } catch (err) {
      if (codeOf(err) !== "PRODUCT_NOT_READY") throw err;
      await sleep(3000);
    }
  }
  check("recurring streams available", (recurring?.outflow_streams.length ?? 0) > 0, `${recurring?.outflow_streams.length ?? 0} outflow`);
  if (recurring) fixtures.recurring = { inflow_streams: recurring.inflow_streams, outflow_streams: recurring.outflow_streams };

  // 4. The plan's open question: is a cursor saved mid-pagination (has_more = true) valid later,
  //    from a new client (a new process)? Compare with a straight full pull.
  const midToken = await newItem(DYNAMIC_USER);
  await waitForBackfill(midToken);
  const full = await syncAll(midToken, "", 500);
  const fullIds = new Set(full.pages.flatMap((p) => p.response.added.map((t) => t.transaction_id)));
  const first = await plaid.transactions.sync({ access_token: midToken, count: 10 } as Plaid.TransactionsSyncRequest);
  let resumed: { ok: boolean; detail: string };
  if (!first.has_more) {
    resumed = { ok: false, detail: "first page had has_more=false; can't test" };
  } else {
    try {
      const rest = await syncAll(midToken, first.next_cursor, 10, newClient());
      const ids = new Set([...first.added, ...rest.pages.flatMap((p) => p.response.added)].map((t) => t.transaction_id));
      const same = ids.size === fullIds.size && [...ids].every((id) => fullIds.has(id));
      resumed = { ok: same, detail: `${ids.size} via resume vs ${fullIds.size} via full pull` };
    } catch (err) {
      resumed = { ok: false, detail: `resume failed: ${codeOf(err) ?? String(err)}` };
    }
  }
  check("resuming from a mid-pagination cursor in a new client returns the same set", resumed.ok, resumed.detail);
  fixtures.findings = { midPaginationResume: resumed, checkedAt: new Date().toISOString() };

  // 5. /sandbox/transactions/create shows up in the next sync without a refresh.
  const before = await syncAll(token, "", 500);
  const today = new Date().toISOString().slice(0, 10);
  await plaid.sandbox.createTransactions({
    access_token: token,
    transactions: [{ date_transacted: today, date_posted: today, amount: 12.34, description: "VAULT SANDBOX CHECK" }],
  } as Plaid.SandboxTransactionsCreateRequest);
  const created = await waitForChanges(token, before.cursor);
  check(
    "sandbox-created transaction arrives through sync",
    !!created?.pages.some((p) => p.response.added.some((t) => t.name === "VAULT SANDBOX CHECK"))
  );

  // 6. fire_webhook accepts SYNC_UPDATES_AVAILABLE for a Transactions Item.
  const fired = await plaid.sandbox.fireItemWebhook({
    access_token: token,
    webhook_type: "TRANSACTIONS",
    webhook_code: "SYNC_UPDATES_AVAILABLE",
  } as Plaid.SandboxItemFireWebhookRequest);
  check("fire_webhook SYNC_UPDATES_AVAILABLE", fired.webhook_fired === true);

  // 7. reset_login → ITEM_LOGIN_REQUIRED on the next call.
  await plaid.sandbox.resetItemLogin({ access_token: token });
  try {
    await plaid.accounts.get({ access_token: token });
    check("reset_login makes the next call fail with ITEM_LOGIN_REQUIRED", false, "call succeeded");
  } catch (err) {
    const code = codeOf(err);
    check("reset_login makes the next call fail with ITEM_LOGIN_REQUIRED", code === "ITEM_LOGIN_REQUIRED", code ?? "no code");
    fixtures.loginRequiredError = (err as { body?: unknown }).body ?? null;
  }

  if (WRITE) {
    mkdirSync(OUT, { recursive: true });
    for (const [name, value] of Object.entries(fixtures)) {
      const path = join(OUT, `${name}.json`);
      const text = `${JSON.stringify(value, null, 2)}\n`;
      const leaks = findLeaks(text);
      if (leaks.length > 0) throw new Error(`Refusing to write ${path}: ${leaks.map((l) => l.kind).join(", ")}`);
      writeFileSync(path, text);
      console.log(`wrote ${path}`);
    }
  }
}

main()
  .catch((err) => {
    check("flows ran to completion", false, codeOf(err) ?? (err instanceof Error ? err.message : String(err)));
  })
  .finally(async () => {
    for (const token of tokens) await plaid.item.remove({ access_token: token }).catch(() => undefined);
    const failed = checks.filter((c) => !c.ok);
    console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
    process.exit(failed.length > 0 ? 1 : 0);
  });
