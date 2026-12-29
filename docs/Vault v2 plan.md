# Vault v2 plan

Dec 16, 2026 · @Caleb · Updated Dec 17, 2026 (M0 findings)

## Vision and principles

Vault v2 is a single-user personal finance PWA that syncs every account through Plaid and turns the data into a daily glance, timely nudges and an AI layer, built on the same stack and patterns as axis.

Vault v1 was an Electron + Next.js desktop app fed by CSV/XLSX/PDF imports. Much of its code existed only to get data in: column mapping, file parsers, duplicate detection and date normalization. Plaid’s Trial plan makes all of that obsolete, so v2 is a fresh repo, not a rewrite. Only the categorization prompt builder and the Jaro-Winkler vendor matcher carry over.

**Principles**

- **Just for me.** One user, locked down. No sign-ups, no multi-tenant concerns, no Plaid Production approval.
- **Push, don’t poll.** Webhooks and scheduled jobs keep data fresh, and the app tells me when something matters.
- **Glanceable first.** The home tab answers “am I OK?” in one number before anything else.
- **Treat Item slots as a budget.** The Trial plan allows 10 Production Items for the life of the account, and removing an Item does not give its slot back. Every flow that creates an Item is guarded, and two slots stay in reserve.
- **Never upgrade.** Moving from the Trial plan to paid Production is one-way, so nothing in v2 may depend on a paid-plan product.
- **$0 to run.** Every service stays on a free tier, with no billing accounts or cards on file. A feature that needs a paid tier waits or gets redesigned.
- **Axis parity.** Reuse axis’s architecture, PWA shell, push, cron and AI patterns wherever they fit.

## MVP scope

The MVP has five features, all built on one reliable sync pipeline. Everything else waits until the data has been trustworthy for a few weeks.

| Feature | What it does | Plaid products |
| --- | --- | --- |
| Sync and accounts | Link banks, sync transactions, holdings and liabilities; an accounts tab with balances and connection health | Transactions, Balance, Investments, Liabilities |
| Safe to spend | One number on the home tab: cash, minus everything owed on cards, minus bills due in the next 30 days, plus how long it lasts at my usual pace | Transactions, Liabilities, Recurring |
| Subscription radar | Every recurring charge with its yearly cost and last price change | Transactions (Recurring) |
| Push alerts | Statement due soon, high utilization before statement close, subscription price increases, large or duplicate charges | Liabilities, Transactions |
| Weekly recap | An AI summary card every Monday, like axis’s WeeklyAiSummaryCard | Transactions |

**Deferred to v2.1 and later:** Ask Vault chat, merchant pages (built in M6), spending map, Fidelity deep dive, no-spend streak calendar, splits/IOUs, card optimizer, Vault Wrapped, axis crossover, v1 history import. See Open questions and later ideas.

## Institutions and slot plan

Slots 1–4 are the accounts I use today and get linked in M2. Slots 5–7 are held for institutions I might open accounts at later. They’re linked only if and when that happens. Each login is one Item, so a Chase login with checking and cards uses one slot, not two.

| Slot | Institution | Accounts | Products requested | Status |
| --- | --- | --- | --- | --- |
| 1 | Chase | Checking, credit cards | `transactions`; `liabilities` if supported | OAuth. Included in Trial (the Dashboard shows “Automatic bank access”, Dec 17) |
| 2 | American Express | Credit cards | `transactions`; `liabilities` if supported | OAuth. Covered by “Automatic bank access” on Trial; `/institutions/get_by_id` before linking |
| 3 | Bank of America | Checking, credit cards | `transactions`; `liabilities` if supported | OAuth. Included in Trial |
| 4 | Fidelity | Brokerage, retirement (no cash management account) | `investments` only | **Works on Trial: linked Dec 18, 2026 (M2).** There was no way to request it on Trial (see below), so it was tried last |
| 5 | Robinhood (future) | Brokerage, and the Gold Card or Robinhood Banking if I ever use them | `investments`; `transactions` if it has cash or card accounts | Plaid’s Investments product supports Robinhood, including tax lots |
| 6 | Capital One (future) | Credit cards, including any Discover card | `transactions`; `liabilities` if supported | OAuth. Check with `/institutions/get_by_id` before linking |
| 7 | Citi (future) | Credit cards | `transactions`; `liabilities` if supported | OAuth. Check with `/institutions/get_by_id` before linking |
| 8 | Unassigned | | | |
| 9–10 | Reserve | | | Never used for a new institution. Only for re-linking an Item that update mode can’t repair |

- **Discover is moving into Capital One.** Capital One has been moving Discover accounts onto its own platform in waves since mid-2026. Migrated cards land in the cardholder’s Capital One login, and Plaid connections to Discover break at migration and have to be re-linked through Capital One. If I ever get a Discover card, it belongs on the Capital One Item and never gets its own slot.
- **Link order:** Chase, Amex, BofA, then Fidelity once access is granted. Chase goes first because it has checking and cards, which covers most of the data the features need.
- **Optional products:** pass `liabilities` in `required_if_supported_products`, not `products`, so Link never hides a bank that lacks it.
- **Check before linking:** `/institutions/get_by_id` shows each institution’s supported products and OAuth status without creating an Item. Run it for every institution in the table before M2.
- **New accounts at linked institutions cost no slot.** For another Chase or Amex card, or a BofA savings account, Plaid sends `NEW_ACCOUNTS_AVAILABLE`, and update mode with account selection adds it to the existing Item.
- **Running out of slots isn’t a plan.** Making a second Plaid team to get 10 more Items probably goes against what the Trial plan is for. Check Plaid’s terms before ever relying on it. It would also mean re-linking every bank under the new keys. Data already in Supabase would survive, though, so nothing would be lost.
- **Fidelity on Trial (checked Dec 17, 2026).** The Dashboard’s OAuth institutions tab on a Trial team shows only “Automatic bank access: No action is needed to access banks through Plaid’s free trial,” with no per-institution list and no Request access button. Fidelity’s own Dashboard page offers no request either. Plaid’s billing docs say “After upgrading, you may also need to request access to Fidelity in order to add additional Items at that institution,” and its Aug 2026 update describes the request flow (OAuth Institution tab → Request access) without saying it applies to Trial. Its Dashboard details page lists it as `ins_12`, with `investments`, `transactions` and `liabilities` among its supported products. That describes the institution, not whether this team can reach it. So a Trial team can’t request Fidelity. It may already be included or it may not, and upgrading to find out is ruled out. The safe test is linking it in M2, after the other three: a bank Link won’t connect never reaches the token exchange, so it never uses a slot.
- **Fidelity is not on the MVP’s critical path.** None of the five MVP features needs holdings. The only thing that uses it is the net worth change in the weekly recap. If access hasn’t arrived by M2, ship without it.

**Trial plan facts (checked Dec 17, 2026, against Plaid’s docs and support articles)**

- 10 Production Items. `/item/remove` does not free a slot.
- Trial includes OAuth institutions such as Chase and BofA without OAuth registration. Plaid’s changelog mentions a staged Chase rollout for Trial teams. **Confirmed Dec 17:** the new team’s OAuth institutions tab reads “Automatic bank access … through Plaid’s free trial,” which also confirms the team is on Trial, not Limited Production.
- The Trial plan applies to new US and Canadian teams created on or after Apr 15, 2026, with no Production application pending or approved. Older teams keep legacy Limited Production, which **excludes** Chase, BofA and Wells Fargo. I have no team yet, so a new one qualifies. **Never submit a Production application**, because that disqualifies the Trial.
- Included products: a fixed bundle of 8. Auth, Transactions (**including Recurring** and Refresh), Balance, Identity, Assets, **Liabilities**, **Investments** (including Refresh) and Statements. Everything the MVP needs is covered. Statements could feed a later feature too.
- When an Item counts: Plaid’s billing docs say an Item is “typically considered successfully created” once its `public_token` is **exchanged**. Plaid’s duplicate-Item guidance says to check `onSuccess` metadata and never exchange a duplicate. Checking before the exchange, as in step 4 below, is therefore the right guard.
- `transactions.days_requested`: maximum 730, default 90. Recurring Transactions wants at least 180, so 730 covers it.

## Architecture

Vault v2 copies axis’s runtime model: Next.js App Router on Vercel, Supabase for Postgres, Auth and RLS, Plaid webhooks into API routes, and cron-job.org for scheduled work.

*Diagram: Every data path runs through one sync engine on Vercel (runtime architecture · Plaid, Vercel, Supabase)*

Plaid Link runs inside the PWA but hands its `public_token` to the Plaid routes, so access tokens only ever exist on the server and in Supabase.

| Layer | Choice | Axis equivalent |
| --- | --- | --- |
| App | Next.js App Router, React, Server Actions | Same |
| Database / Auth | Supabase Postgres, Auth, RLS | Same |
| Bank data | `plaid` Node SDK (v52: the new typed `PlaidClient`, not the legacy `PlaidApi`) in a `src/lib/plaid` wrapper | `src/lib/strava` wrapper |
| Freshness | Plaid webhooks + “Sync now” button | Strava webhooks + Refresh Strava |
| Scheduled jobs | `/api/cron/*` routes called by cron-job.org with `CRON_SECRET` | `/api/notifications/cron` |
| Notifications | Web Push (VAPID), `push_subscriptions` | Same |
| AI | Groq free tier through a provider-agnostic `lib/ai/llm.ts` (OpenAI-compatible `fetch`, no SDK) + usage tracking | `src/lib/gemini` (Gemini free tier, key in `profiles`) |
| Charts | Hand-drawn SVG and HTML (`components/charts`) | Axis uses Recharts; see Spending |
| Validation | Zod on every API payload and webhook body | Same |
| Offline | Service worker caches the last dashboard snapshot | Custom SW page cache; Home stamps its render time (IndexedDB dropped in M4, see M4 decisions) |

**Free-tier budget** (checked Dec 17, 2026)

| Service | Free tier | What it constrains |
| --- | --- | --- |
| Plaid | Trial plan: 10 Production Items, 8-product bundle | Slot plan above |
| Vercel | Hobby (non-commercial use): functions run up to **300 s** | The 730-day backfill in `after()` has to finish in 5 minutes. `/transactions/sync` returns up to 500 rows a page, so a few thousand rows is a handful of pages, well inside the limit. If one Item ever runs long, `syncItem` saves the cursor and the next webhook or cron run continues where it stopped |
| Supabase | Free plan: 2 projects; **pauses after 7 days of low database activity** | The 15-minute notifications cron queries the database, which keeps the project awake. Supabase emails a warning before it pauses anything |
| cron-job.org | Free | Snapshot, notifications and recap schedules |
| Groq | Free tier. **Confirmed on Groq’s rate-limits page (Dec 18, 2026): 10 requests/min, 100/day, 8K tokens/min and 200K tokens/day for each of `openai/gpt-oss-120b` and `openai/gpt-oss-20b`**, counted per model. Both are production models; Qwen3.8 27B is preview only | The recap is about one call a week. Categorization is batched and cached per merchant, so after the backfill it’s a few calls a day at most. The account’s exact limits are on console.groq.com/settings/limits |
| Web Push, Google OAuth, `*.vercel.app` domain, ngrok (local dev) | Free | No custom domain needed |

**Repo layout**

```
src/
  app/(tabs)/        home, activity, recurring, accounts, settings
  app/api/plaid/     link-token, exchange, webhook, sync
  app/api/cron/      snapshot, notifications (also runs the recap and AI categorization), recap (manual trigger only)
  lib/plaid/         client, sync engine, item guard, webhook verify
  lib/finance/       safe-to-spend, recurring, alerts (pure, unit-tested)
  lib/ai/            recap generation, categorization fallback
  lib/crypto/        access-token encrypt/decrypt
supabase/migrations/
```

The `lib/finance` modules stay pure functions over rows, as axis’s `lib/*.ts` calculators do, so they’re easy to test with Vitest. **Money is integer cents inside `lib/finance` and `lib/ai`.** Rows are converted with `toCents()` at the query boundary and formatted only in the UI. PostgREST hands `numeric` to JavaScript as a float, and float sums drift (0.1 + 0.2 ≠ 0.3), which would show up as a safe-to-spend number off by a cent.

## Plaid integration and sync flow

One sync engine, `syncItem(itemId)`, does all the data work. Webhooks, the cron job and the “Sync now” button all call it, so there is one code path to get right.

**Linking a bank (once per institution)**

1. The settings page lists linked institutions and the slot meter, and asks for confirmation (“This uses slot 5 of 10”) before opening Link. The institution isn’t known until Link finishes, so this confirmation is the real guard against linking the same bank twice.
2. The server counts **every** `plaid_items` row, revoked ones included, and refuses if 8 or more exist (2 held in reserve). Otherwise it calls `/link/token/create` with the products from the slot plan, the webhook URL, and `transactions.days_requested: 730`. This value is fixed when the Item is created. *Built in M1:* the institution isn’t known before Link runs, so the confirmation sheet also asks what is being linked. “A bank or credit card” requests `transactions` with `liabilities` in `required_if_supported_products`; “A brokerage or retirement account” requests `investments` only (Fidelity’s row in the slot plan).
3. Plaid Link runs in the PWA. On success, the client sends `public_token` and `metadata.institution.institution_id` to `/api/plaid/exchange`.
4. The server checks for an existing Item at that institution **before exchanging**. If one exists, it refuses and points to Reconnect. Following Plaid’s guidance, a duplicate `public_token` is never exchanged, so it never becomes a counted Item.
5. The server exchanges for `access_token` + `item_id`, then **immediately** inserts the `plaid_items` row with the encrypted token, before any other Plaid call. After the exchange the Item is real and its slot is used, so losing the token here would leave an orphan that can’t be recovered. If the insert fails, retry it; never re-run Link. Then insert `accounts` from `/accounts/get`. Slots used = row count. There is no separate counter.
6. The server starts a first `syncItem` in `after()` and returns. That first sync gets only recent transactions. Plaid fills in the rest in the background and sends `SYNC_UPDATES_AVAILABLE` with `historical_update_complete: true` when the full 730 days are ready. Until then the accounts tab shows “Backfilling history.”

**`syncItem` steps**

1. **Take the item’s lease.** A conditional update sets `sync_lock_until = now() + 5 min` only if it is null or expired. If another run holds it, set `sync_requested = true` and return. Webhooks, cron and “Sync now” can fire together, and this keeps two runs from applying the same pages.
2. Load the item’s `transactions_cursor` (null on first run).
3. Loop `/transactions/sync` until `has_more` is false, **collecting** `added`, `modified` and `removed` in memory. If Plaid returns `TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION`, throw the batch away and restart from the cursor of step 2, as Plaid’s docs require.
4. **Apply everything in one Postgres function** called through `rpc('apply_transactions_sync', …)`. supabase-js can’t run multi-statement transactions, so the function inserts `added`, updates `modified`, deletes `removed` and saves `next_cursor` in one transaction. A crash never skips or replays a page.
5. Refresh cached balances with `/accounts/get` (not `/accounts/balance/get`, which hits the bank and is rate-limited). *Built in M1:* this runs **before** step 4, so a brand-new account exists before its transactions are applied; `apply_transactions_sync` aborts the whole batch if a row names an account the Item doesn’t have.
6. If the item has those products, refresh `/investments/holdings/get`, `/liabilities/get` and `/transactions/recurring/get`.
7. Write `last_synced_at`, or `error_code` on failure. Release the lease. If `sync_requested` was set while running, clear it and run once more.

Vercel Hobby functions stop after 300 s. ~~Each page is a checkpoint: if time runs short (over about 240 s), `syncItem` applies what it has collected, saves that cursor and stops.~~ **Changed in M1 (Dec 18, 2026): no mid-pagination checkpoint.** Plaid’s docs (checked Dec 18) never say a cursor from a `has_more: true` page may be saved and resumed later; they say to retrieve all available updates before persisting, and to restart the whole loop from the first page’s cursor on `TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION`. So `syncItem` collects every page in memory and applies once, when `has_more` is false. If the 240 s budget runs out first, it applies nothing and the next trigger starts again from the saved cursor. At 500 rows a page that only matters past roughly 100,000 transactions. `record-sandbox.ts` also tests a mid-pagination resume in Sandbox and records the result in `src/test/fixtures/plaid/sandbox/findings.json`; even if it works, the docs-backed behavior stays. **Result (live Sandbox, Dec 18): it works.** On a settled Item, a cursor from a `has_more: true` page, resumed 30 s later from a new client, returned exactly the same 392 transactions as a straight pull. If the data changed in between, Plaid answered `TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION` instead of returning a wrong set. That's undocumented behavior, so the design above stays as it is.

**`apply_transactions_sync` details (M1).** It only applies if the stored cursor still equals the cursor the run started from, so a batch can never be applied twice (for example after a lease expired mid-run); a mismatch returns `applied: false` and the run reports `stale`. Within a batch the last occurrence of a transaction id wins. My edit columns (category, note, overrides) are never touched by an update from Plaid.

**Webhooks handled**

| Webhook | Action |
| --- | --- |
| `TRANSACTIONS: SYNC_UPDATES_AVAILABLE` | `syncItem` |
| `TRANSACTIONS: RECURRING_TRANSACTIONS_UPDATE` | Refresh recurring streams |
| `HOLDINGS: DEFAULT_UPDATE`, `INVESTMENTS_TRANSACTIONS: DEFAULT_UPDATE` | Refresh investments |
| `LIABILITIES: DEFAULT_UPDATE` | Refresh liabilities |
| `ITEM: ERROR` (e.g. `ITEM_LOGIN_REQUIRED`), `ITEM: PENDING_DISCONNECT` | Mark the item as needing repair and send a push |
| `ITEM: NEW_ACCOUNTS_AVAILABLE` | Show “New account found” on the accounts tab; tapping it opens update mode with account selection (no new slot) |

*Built in M1:* `ITEM: PENDING_EXPIRATION`, `USER_PERMISSION_REVOKED` and `USER_ACCOUNT_REVOKED` are treated like `PENDING_DISCONNECT` (needs repair, connection alert), and `PENDING_EXPIRATION`'s `consent_expiration_time` is saved to `consent_expires_at`; `ITEM: LOGIN_REPAIRED` clears the repair state and syncs; an `ITEM: ERROR` whose code update mode can’t fix (e.g. `INTERNAL_SERVER_ERROR`) only records `error_code`. Webhooks for unknown or revoked Items get a 200 and are ignored. The connection alert is delivered at once, even in quiet hours; other alerts raised during quiet hours keep `pushed_at` null until the notifications cron delivers them after quiet hours end (M3).

**Repairing a connection.** When an item needs repair, the accounts tab shows a “Reconnect” button. It opens Link in update mode: `/link/token/create` with the existing `access_token` and no `products`. This never creates a new Item, so it never uses a slot.

**Pending to posted.** A pending charge arrives with its own `transaction_id`. When it settles, `/transactions/sync` removes the pending row and adds a posted row whose `pending_transaction_id` points to it. On insert, copy any user edits (category override, note, split) from the removed pending row to the posted one, so edits survive settlement. Both arrive in the same batch, so `apply_transactions_sync` must insert `added` (copying edits by `pending_transaction_id`) **before** it deletes `removed`.

**Development.** All development and tests run against Sandbox. Production keys exist only in the Vercel production environment.

**Sandbox facts (checked against Plaid’s docs Dec 18, 2026).**
- `/sandbox/item/fire_webhook` codes: `DEFAULT_UPDATE`, `HISTORICAL_UPDATE`, `NEW_ACCOUNTS_AVAILABLE`, `SMS_MICRODEPOSITS_VERIFICATION`, `USER_PERMISSION_REVOKED`, `USER_ACCOUNT_REVOKED`, `PENDING_DISCONNECT`, `CONSENT_UPDATED`, `PENDING_EXPIRATION`, `RECURRING_TRANSACTIONS_UPDATE`, `LOGIN_REPAIRED`, `SYNC_UPDATES_AVAILABLE`, `PRODUCT_READY`, `ERROR`. Types include `TRANSACTIONS`, `ITEM`, `HOLDINGS`, `INVESTMENTS_TRANSACTIONS`, `LIABILITIES`. `SYNC_UPDATES_AVAILABLE` and `RECURRING_TRANSACTIONS_UPDATE` need the Transactions product; `ERROR` and `PRODUCT_READY` here are Assets webhooks.
- `/sandbox/transactions/create` adds up to 10 transactions per call to **any** Sandbox Item with Transactions (not only the dynamic user), dated today or up to 730 days back; they appear in the next `/transactions/sync` without a refresh.
- `user_transactions_dynamic` (any non-blank password, via `/sandbox/public_token/create` `override_username`) starts with about 50 transactions per account, pending and posted, with recurring charges on checking and credit. `/transactions/refresh` adds new pending charges, posts pending ones and fires the transaction webhooks.
- `/sandbox/public_token/create` accepts `options.webhook` and `options.transactions.days_requested` (max 730).
- **Observed live (Dec 18, `npm run record:sandbox`, 11/11 checks).**
  - The first pull comes in stages. Polls from an empty cursor first return nothing with `next_cursor: ""` (status `NOT_READY`, then `INITIAL_UPDATE_COMPLETE` and even `HISTORICAL_UPDATE_COMPLETE` with zero rows), and only later the data. `syncItem` applies nothing and leaves the cursor unset for those polls (replay test).
  - `TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION` really happens while the historical pull lands (once or twice per run), so the restart rule isn't theoretical.
  - Not every `/transactions/refresh` changes anything. When one does, posted rows arrive with `pending_transaction_id` and the pending rows come in `removed` in the same batch (15–16 per run).
  - `/transactions/sync` has a per-Item rate limit, `TRANSACTIONS_SYNC_LIMIT`; paging at `count=10` while polling tripped it. vault pages at 500, so a real sync is a handful of calls.
  - Sandbox now and then returns `INTERNAL_SERVER_ERROR`. The script retries that error and the rate limit twice and names the failing call.
  - Recordings live in `src/test/fixtures/plaid/sandbox/`. `sandbox-replay.int.test.ts` replays them through `syncItem` into local Supabase, one cron run per recorded poll.
- **Webhooks observed live (Dec 18, `npm run record:webhook` through an ngrok tunnel).**
  - Before an Item's first `/transactions/sync` call, Plaid sends the legacy `TRANSACTIONS: INITIAL_UPDATE` / `HISTORICAL_UPDATE`. After it, Plaid sends `SYNC_UPDATES_AVAILABLE` (both kinds arrived in the same run). vault treats all three as sync triggers, and the exchange route syncs at once.
  - `/sandbox/item/reset_login` fires `ITEM: ERROR` with `ITEM_LOGIN_REQUIRED`.
  - `fire_webhook` `NEW_ACCOUNTS_AVAILABLE` is refused with `SANDBOX_ACCOUNT_SELECT_V2_NOT_ENABLED` unless Account Select v2 is on for the Link customization. It stays covered by synthetic tests only.
  - `PENDING_EXPIRATION` carries `consent_expiration_time`, which is now stored in `plaid_items.consent_expires_at`.
  - Every captured webhook (6) passed vault's verifier against the key Plaid served for its `kid`. JWT payloads hold only `iat` and `request_body_sha256`, and the headers carry `alg: ES256` and `kid`.
  - The bodies, JWTs and that public key are in `src/test/fixtures/plaid/webhooks/`. `webhook-recorded.test.ts` checks them offline, including a one-character tamper, a replay six minutes later, an expired key and a wrong key.
- **Plaid Link observed live (Dec 18, `npm run e2e:live`).**
  - New link goes: phone number (vault skips it with "Continue without phone number") → institution search → credentials → "Your accounts" (every account preselected and locked) → **"Vault is building something new. You're helping them test by sharing your account data." → Share data**. That last screen is the Trial plan's disclosure, and it will show in M2 with real banks too.
  - Update mode asks only for the password, with the username prefilled.
  - Linking an already-linked institution completes in Link, then vault refuses it before exchanging the public token.
- OAuth on the web works without a `redirect_uri` (Link opens the bank in a pop-up, or a new tab on mobile web); webviews need one, and Plaid says nothing about installed PWAs. **So M2 links real banks from a desktop browser**, not the installed app.

## Supabase schema

The schema mirrors Plaid’s model (items → accounts → transactions) and adds my own layers on top: overrides, snapshots, alert dedupe and recaps. Every table has `user_id` with an RLS policy of `user_id = auth.uid()`, as in axis, even though only one user exists.

```sql
-- Plaid connections (one row per Item = one Trial slot)
create table plaid_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users,
  plaid_item_id text unique not null,
  institution_id text not null,
  institution_name text not null,
  access_token_enc bytea not null,        -- encrypted, never sent to the client
  products text[] not null,
  transactions_cursor text,
  status text not null default 'ok',      -- ok | needs_repair | revoked (never delete rows: count = slots used)
  error_code text,
  consent_expires_at timestamptz,
  initial_update_complete boolean not null default false,
  historical_update_complete boolean not null default false,
  sync_lock_until timestamptz,            -- lease so only one syncItem runs per item
  sync_requested boolean not null default false,
  refresh_requested_at timestamptz,       -- "Sync now" cooldown for /transactions/refresh (1 h)
  last_synced_at timestamptz,
  created_at timestamptz default now(),
  unique (user_id, institution_id)        -- duplicate guard, enforced by the database
);

create table accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  item_id uuid not null references plaid_items on delete cascade,
  plaid_account_id text unique not null,
  name text, official_name text, mask text,
  display_name text,                      -- my rename; falls back to name
  type text, subtype text,                -- depository | credit | investment | loan
  current_balance numeric, available_balance numeric, credit_limit numeric,
  iso_currency_code text default 'USD',
  hidden boolean default false,
  is_spending_cash boolean not null default false,  -- set true for checking on insert; feeds safe to spend
  updated_at timestamptz
);

create table transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  account_id uuid not null references accounts on delete cascade,
  plaid_transaction_id text unique,       -- null for CSV backfill rows
  pending_transaction_id text,
  pending boolean not null,
  date date not null, authorized_date date,
  amount numeric not null,                -- Plaid sign: positive = money out
  merchant_name text, name text,
  pfc_primary text, pfc_detailed text,    -- Plaid personal_finance_category
  pfc_confidence text,                    -- VERY_HIGH | HIGH | MEDIUM | LOW | UNKNOWN; LOW/UNKNOWN go to the AI fallback
  category_override text,                 -- my edit wins over pfc; values come from the PFC primary list
  note text,
  income_override boolean,                -- null = let isIncome decide; true/false = my call
  spending_override boolean,              -- null = let isSpending decide; false = "not spending" (paid back)
  location jsonb,
  source text not null default 'plaid',   -- plaid | csv_v1
  created_at timestamptz default now()
);
create index on transactions (user_id, date desc);
create index on transactions (account_id, date desc);

-- Plaid has no balance history, so a daily cron job builds it
create table balance_snapshots (
  user_id uuid not null,
  account_id uuid not null references accounts on delete cascade,
  snapshot_date date not null,
  current_balance numeric, available_balance numeric,
  primary key (account_id, snapshot_date)
);

create table liabilities (
  account_id uuid primary key references accounts on delete cascade,
  user_id uuid not null,
  last_statement_balance numeric, last_statement_issue_date date,
  minimum_payment_amount numeric, next_payment_due_date date,
  last_payment_amount numeric, last_payment_date date,  -- "paid since statement?" comes from here
  is_overdue boolean,
  aprs jsonb, updated_at timestamptz
);

create table recurring_streams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  plaid_stream_id text unique not null,
  account_id uuid references accounts on delete cascade,
  direction text not null,                -- inflow | outflow
  merchant_name text, description text,
  frequency text,                         -- WEEKLY | MONTHLY | ANNUALLY ...
  average_amount numeric, last_amount numeric,
  last_date date, predicted_next_date date,
  status text, is_active boolean,
  plaid_transaction_ids text[],           -- previous charge amount (for "price up") comes from these rows
  user_status text,                       -- keep | review | null
  updated_at timestamptz
);

create table securities (
  plaid_security_id text primary key,
  ticker text, name text, type text, close_price numeric, close_price_as_of date
);
create table holdings (
  user_id uuid not null,
  account_id uuid not null references accounts on delete cascade,
  plaid_security_id text not null references securities,
  quantity numeric, cost_basis numeric, institution_value numeric,
  primary key (account_id, plaid_security_id)
);

-- Merchant-level rules, e.g. "anything from X is Travel"
create table merchant_rules (
  user_id uuid not null, merchant_key text not null, category text not null,
  primary key (user_id, merchant_key)
);

-- Axis's dedupe-by-type+key pattern, extended into an inbox: every alert
-- is a row, push is just one way of delivering it
create table alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null, type text not null, dedupe_key text not null,
  payload jsonb not null,                 -- amounts, merchant, account, links
  created_at timestamptz default now(),
  pushed_at timestamptz,                  -- null while held by quiet hours
  dismissed_at timestamptz,
  unique (user_id, type, dedupe_key)
);

create table ai_recaps (
  user_id uuid not null, week_start date not null,
  status text not null,                   -- ready | incomplete
  body text not null,
  source text not null,                   -- llm | template
  model text, prompt_version int,
  facts jsonb not null,                   -- exact input, so any recap can be reproduced or debugged
  regenerations int not null default 0,
  created_at timestamptz default now(),
  primary key (user_id, week_start)
);

-- Labels for person-to-person transfer sources, so real names never leave the app
create table counterparty_aliases (
  user_id uuid not null, merchant_key text not null, alias text not null,
  primary key (user_id, merchant_key)
);

-- One AI category guess per merchant for low-confidence PFC rows
create table merchant_ai_categories (
  merchant_key text primary key, category text not null,
  model text, created_at timestamptz default now()
);

-- One row; thresholds tunable without a deploy
create table settings (
  user_id uuid primary key,
  safe_to_spend_buffer numeric not null default 200,
  next_income_date date,                  -- optional; when set, safe to spend also shows $/day until then
  bills_horizon_days int not null default 30,
  large_charge_amount numeric not null default 250,
  large_charge_median_multiple numeric not null default 3,
  utilization_alert_pct numeric not null default 30,
  quiet_hours_start time not null default '22:00',
  quiet_hours_end time not null default '08:00',
  time_zone text not null default 'America/New_York'
);

-- push_subscriptions and notification_preferences: copy from axis
```

`securities` is shared reference data with no `user_id`. Its policy allows reads by `authenticated` and writes only by the service role.

**Built in M1 (`002_core_schema.sql`, `003_sync_functions.sql`), with these additions to the sketch above:**
- `plaid_items.new_accounts_available` (drives the “Add account” banner) and a `status` check constraint.
- `transactions.merchant_key`, normalized in TypeScript at sync time (`lib/finance/merchant-key.ts`) and indexed, so rules, AI guesses and aliases join on it.
- `recurring_streams.pfc_primary`, so safe to spend can leave out `TRANSFER_*` and `LOAN_PAYMENTS` streams.
- `v_transactions` also returns `category_source` (`override`, `rule`, `ai`, `bank`) for the “From bank data / Your rule / …” label, and is `security_invoker` so RLS applies.
- `v_transactions` also returns `spent_on` (the authorized date, else the posted date) and `spending_group` (the effective category, with groceries apart from other food, and `UNCATEGORIZED` for none). Added in migration 007; see Spending.
- Grants are per column where the user edits: `plaid_items` exposes only non-secret columns to `authenticated` (never `access_token_enc`, the cursor or the lease); accounts allow updating only `display_name`, `hidden` and `is_spending_cash`; transactions only `category_override`, `note`, `income_override` and `spending_override`. `merchant_rules`, `counterparty_aliases` and `settings` are writable by their owner; everything else is read-only to the user.
- The access token is encrypted with AES-256-GCM using the Plaid `item_id` as authenticated data, so a ciphertext only decrypts on the row it was made for.

**Grants (found in M0):** the local Supabase stack grants every new `public` table to `anon` by default. RLS alone hides the rows, but every vault migration also runs `revoke all … from anon` and grants `authenticated` and `service_role` explicitly. A pgTAP test asserts `anon` gets a permission error, and it fails if the `revoke` is removed.

**Categories.** Plaid’s personal finance categories (PFC) are the only category list. Overrides and merchant rules pick from the PFC primary list too. The effective category for any transaction is `coalesce(category_override, merchant_rules.category, <AI guess if pfc_confidence is LOW/UNKNOWN>, pfc_primary)`. A view `v_transactions` exposes it so every feature reads the same answer. The v1 prompt builder becomes the fallback for `pfc_confidence` LOW or UNKNOWN, with its output limited to PFC primaries:
- **Per merchant, not per transaction.** Guesses are cached in `merchant_ai_categories`, so each merchant is asked about once, ever.
- **Batched.** One call covers up to about 50 unknown merchants, matching how the v1 builder already sends everything in one request. Calls stay under the free tier’s per-minute token cap.
- **Drip-fed after the backfill.** Two years of history can hold hundreds of low-confidence merchants. The notifications tick works through them a few batches at a time, and those rows show PFC’s own category until their turn comes. v1’s five reward categories (Dining, Groceries, Gas, Travel, Other) come back later as a `pfc_detailed → reward_category` mapping for the card optimizer.

**What counts as spending.** One shared `isSpending(tx)` in `lib/finance` honors `spending_override` first (a charge I marked “not spending” because it gets paid back), then excludes `TRANSFER_IN`, `TRANSFER_OUT` and `LOAN_PAYMENTS` (credit card payments included), and anything on investment accounts. Without it, paying a card from checking counts twice and sets off the large-charge alert. Refunds (negative amounts in a spending category) offset spending in that category. Every feature uses this helper.

## Security

Vault v2 puts bank data on a public URL, so it gets stricter defaults than axis. Plaid credentials and access tokens never reach the browser.

- **One account only.** Sign in with Google OAuth through Supabase, as axis does. Magic links open in Safari, not the installed iOS PWA, so the session would land outside the app. Turn off sign-ups in Supabase Auth after creating my user. `src/proxy.ts` also checks an `ALLOWED_USER_ID` env var and rejects any other session, and `getSession()` holds the same rule behind every page, route and server action, because Next forwards an action posted to a public page.
- **Content-Security-Policy with a nonce per request** (`lib/security/csp.ts`, set by `src/proxy.ts`). Supabase’s session cookies are readable by JavaScript, so only nonced scripts run and pages talk only to Vault, Supabase and Plaid. Every page renders per request for this, `/login` included. The fixed headers (no framing, no sniffing, referrer, permissions) are in `next.config.ts`.
- **Shared tables follow my rows.** `securities` and `merchant_ai_categories` have no `user_id`, so their policies show a user only what their own holdings and transactions point at.
- **Push endpoints must be a real push service** (`lib/notifications/endpoint.ts`), checked on save and again on send.
- **Separate Supabase project.** Vault gets its own project, not a schema inside axis’s, so a mistake in axis can never expose bank data. The free tier allows two projects, and the 15-minute cron keeps vault’s from pausing.
- **Access tokens encrypted at rest.** Encrypt with AES-256-GCM in `lib/crypto` using a key from `TOKEN_ENCRYPTION_KEY`, which lives only in Vercel env. Supabase Vault is an alternative. Either way, the `plaid_items` table is only readable by the service role, never through the anon key.
- **Webhook verification.** Verify the JWT in the `Plaid-Verification` header with the key from `/webhook_verification_key/get`, and check the body’s SHA-256 hash and the token’s age. Reject anything unverified before touching the database. The route is public, so lookups of unknown key ids are limited to 10 a minute per server instance.
- **Cron routes** require `Authorization: Bearer <CRON_SECRET>`, as in axis.
- **Server-only Plaid client.** The Plaid client is imported only from server code. Add `import 'server-only'` to `lib/plaid` so a client import fails the build.
- **No secrets in logs.** Redact `access_token`, `public_token` and account numbers from error logging.
- **AI calls get summaries, not raw rows.** The weekly recap sends only `RecapFacts` (category totals, notable merchants, subscription changes) to the LLM provider. Categorization sends only merchant names. Never account numbers, balances or full transaction dumps. Person-to-person transfer counterparties are replaced with my alias or “a Zelle transfer,” so other people’s names never leave the app. That covers recurring payments (rent by Zelle is a bill), and categorization checks the bank’s text as well as the merchant key, which drops `PAYPAL *`.
- **Data portability.** Port axis’s `data-portability.ts` so I can export everything as JSON or CSV.

## MVP feature specs

Each feature is a pure function in `lib/finance` over rows from Supabase, plus one UI card. Thresholds live in a `settings` row so I can tune them without a deploy.

### Safe to spend

Shows how much of my cash is actually free. Two facts shape it:
- I pay every card in full, so money spent on a card is already spent. A swipe should lower the number right away, not when the statement closes.
- My income is irregular: part from my parents, part from odd sources, usually by direct deposit. There’s no reliable payday to count down to, so the number never assumes income that hasn’t arrived.

The formula:
- **Cash** = sum of `available_balance` on accounts marked as spending cash (checking by default). Pending debit-card charges are already reflected in it.
- **Owed on cards** = for every credit account, `current_balance` plus pending charges not yet included in it. Issuers differ on whether the current balance includes pending charges; Gate B checks this per issuer against their sites.
- **Committed** = outflow recurring streams on **any** account with `predicted_next_date` within the next 30 days (`bills_horizon_days`). A subscription charged to a card next week is money I’ll owe, so it counts. Streams in `TRANSFER_*` or `LOAN_PAYMENTS` are left out, because card payments are already covered by “owed on cards.”
- **Safe to spend** = cash − owed on cards − committed − buffer (default $200).
- **Runway (the subline)** = safe to spend ÷ my usual daily spending, shown as “lasts ~N days at your usual pace.” Usual daily spending is the 8-week average of `isSpending` charges that don’t belong to a recurring stream, since those are already in “committed.” If `next_income_date` is set in settings, the subline becomes “$X/day until {date}” instead.
- Income only counts once it lands, so the number is deliberately conservative. A deposit from my parents raises it the moment it posts.
- Tapping the number shows the breakdown, so it’s never a black box.

**Income.** `isIncome(tx)` in `lib/finance` counts `INCOME_*` categories, plus `TRANSFER_IN` that isn’t a move between my own accounts. A transfer in is treated as one of my own moves when a linked account has an outflow of the same amount within 3 days. Money from my parents arrives as transfers (Zelle or ACH), so without this rule it would never count as income. The Recurring tab and the recap use it.

### Subscription radar

Lists every active outflow recurring stream, sorted by yearly cost.

- Yearly cost = `average_amount` × periods per year for its `frequency`.
- Flags: **price up** (last amount more than 3% above the previous), **new** (first seen in the last 45 days), **quiet** (no charge in more than 1.5 cycles, likely cancelled).
- I can mark a stream “keep” or “review”; review items appear in the weekly recap.

### Push alerts

The notifications cron job runs every 15 minutes. Each alert type has a `dedupe_key` so it fires once.

| Alert | Trigger | Dedupe key |
| --- | --- | --- |
| Statement due | `next_payment_due_date` within 3 days and `last_payment_date` before `last_statement_issue_date` (or `is_overdue`) | account + due date |
| High utilization | Utilization above 30% within about 5 days of the estimated statement close (last issue date + 1 month) | account + statement month |
| Price increase | A recurring stream’s newest charge is higher than the previous one | stream + date |
| Large charge | `isSpending` and over 3× the median for its category, or over a fixed amount (default $250) | transaction id |
| Possible duplicate | Same merchant and amount within 48 hours | both transaction ids |
| Refund overdue (M7) | A charge I marked “refund expected” has passed its date with no matching credit | transaction id and date |
| Connection broken | Item status changes to `needs_repair` | item + error code |

Quiet hours (default 10pm–8am) delay all alerts except connection broken.

### Weekly recap

A short note every Monday about last week: what stood out, what changed, what’s coming. It follows axis’s weekly-summary pattern. **Code decides what matters and the model only writes it up.** That’s what makes a templated fallback cheap, and it keeps the model from picking its own “insight.”

Pipeline (all of it pure and unit-tested except the LLM call):

```
eligibility → facts (lib/finance/recap-facts.ts) → ranked highlights → LLM prose → validator → store + push
                                                                   ↘ (on any failure) template prose ↗
```

**When it runs**
- The week runs Monday through Sunday in `settings.time_zone`, and the recap covers the previous full week. `week_start` is that Monday.
- No separate Monday cron job. Each 15-minute notifications tick checks: is it past 08:00 Monday local time, and does this week still lack a `ready` row in `ai_recaps`? If so, it generates one. Failures and stale data then retry on their own at the next tick.
- Transactions are placed in a week by `authorized_date`, falling back to `date`, which is when I actually spent the money. Pending charges are included. Late changes after Monday don’t rewrite a recap that’s already written.

**Eligibility** (`lib/ai/recap-eligibility.ts`). Every Item with transactions has to be `ok`, synced within the last 24 hours, and `historical_update_complete`.
- If not, the tick writes a row with `status = 'incomplete'` and a body naming what’s wrong (“Amex hasn’t synced since Thu; recap waits for it”), and keeps retrying.
- If it’s still incomplete by Wednesday 08:00, it writes the recap anyway, with a line saying which institution is missing. A late recap is better than none.
- Baselines need history. With fewer than 8 earlier weeks, the average uses what exists and says “baseline: N weeks.” With fewer than 2, the comparison sentences are left out.

**Facts** (`RecapFacts`, also saved to `ai_recaps.facts`)

| Fact | Definition |
| --- | --- |
| `spent` | Sum of `isSpending` charges in the week, net of refunds |
| `baseline` | Average weekly `spent` over the previous 8 weeks |
| `byCategory` | Per PFC primary: this week vs. the category’s 8-week weekly average |
| `topMerchants` | Top 5 merchants by amount, with how many times each was charged |
| `largest` | The single largest `isSpending` charge |
| `subscriptions` | New streams, price changes (old → new), quiet streams, and the radar’s review list |
| `income` | `isIncome` total for the week, by source label (see Privacy below) |
| `netWorthChange` | From `balance_snapshots`, Sunday vs. the Sunday before, split into **cash/credit** and **investments**. Market moves shouldn’t read as a good spending week |
| `comingUp` | Bills and card due dates in the next 7 days |
| `notes` | Baseline length, institutions not linked (e.g. Fidelity still pending), any data gaps |

**Highlights.** `rankHighlights(facts)` scores every candidate observation and keeps the top 3, most notable first, as axis does. Thresholds are constants in code, with tests.

| Candidate | Qualifies when |
| --- | --- |
| Subscription price increase or new subscription | Always (highest priority: money that recurs) |
| Category swing | Change of at least $25 **and** at least 30% vs. that category’s baseline, in either direction |
| Merchant frequency spike | At least 3 charges and at least 2× the merchant’s weekly average (e.g. 5 food-delivery orders vs. a usual 1.5) |
| Unusually large charge | Over 3× the median charge in its category |
| Quiet week | `spent` at least 20% under baseline |
| Income landed | Any `isIncome` this week |
| Bill cluster ahead | 3 or more bills, or over $150 in total, due in the next 7 days |

**Prompt** (`lib/ai/prompts/recap.ts`, versioned with `PROMPT_VERSION`)
- System: “You write a 4–6 sentence weekly money note for one person’s private finance app. Plain prose. No lists, headers, emoji or markdown. Matter-of-fact, like a friend reading the statement with them: no advice (‘you should’, ‘consider’, ‘try to’), no judgment (‘splurge’, ‘great job’). Use only numbers that appear in the facts, rounded to whole dollars. Don’t restate the safe-to-spend number; it’s already on screen.”
- User: the highlights in order (“Lead with #1. Cover #2 and #3 if they fit.”), then the facts as compact JSON, then “If `notes` is non-empty, mention it once, last.”
- Model: `openai/gpt-oss-120b` on Groq with low `reasoning_effort`. The recap is one call of roughly 2k tokens, well inside the free tier’s per-minute token cap. If it returns a 429, retry once on `openai/gpt-oss-20b`: limits are per model, so that has its own pool. Checked Dec 18, 2026: both ids are current, `reasoning_effort` takes `low | medium | high` on gpt-oss, and the call sets `include_reasoning: false` so the reasoning text isn’t returned (`reasoning_format` isn’t supported on gpt-oss). A 429 carries `retry-after` in seconds.

**Validator** (`lib/ai/recap-validate.ts`). The model’s text is accepted only if:
- it’s 200–900 characters with no markdown, bullets or line-start dashes;
- every `$` amount and every `%` in it matches a value in the facts, within $1 or 1 point after rounding. That catches made-up numbers;
- it uses none of the banned advice and judgment phrases.

If the first draft fails, it gets one retry with the failure reason added to the prompt. If that fails too, the template is used.

**Template fallback** (`lib/ai/recap-template.ts`). One sentence template per highlight type, filled from the same facts. For example: “You spent $412 last week, 18% above your usual $349. Dining drove most of it: $156 against a typical $82. Spotify went from $11.99 to $12.99. $300 came in from Parents on Thursday. Three bills ($74) are due this week.” It’s deterministic and tested with snapshot tests, so the card always has something correct even if Groq is down or its rules change.

**Privacy: what goes to the provider.** Only `RecapFacts`. That means merchant names, category totals, amounts and subscription names; no account names, masks, balances or net worth level (only its change).
- Person-to-person transfers (Zelle, Venmo) often carry the other person’s real name, e.g. “ZELLE FROM J DOE.” Those sources are sent as “a Zelle transfer” unless I’ve set an alias in the Income section (“Parents”). Other people’s names never leave the app.

**Delivery**
- One push per recap (`alerts` type `weekly_recap`, dedupe key `week_start`). The title is the headline number (“Last week: $412 spent, +18% vs usual”), the body is the first sentence, and it opens the recap card.
- It’s sent after quiet hours end, so 08:00 local at the earliest.

**Card** (Home, position 6). Header “Last week, Dec 8–14”, then the body. A footer shows where the text came from (“Written by gpt-oss-120b” or “Template · AI unavailable”) and a **See the numbers** link that opens the facts as a table, the same way the safe-to-spend breakdown works. A Regenerate action (`force`, as in axis) is limited to 3 per week.

**Tests**
- `recap-facts` against fixture weeks: a normal week, a refund-heavy week, a week with no income, a week with a new subscription, and a first week with no baseline.
- `rankHighlights` ordering and thresholds.
- Template snapshot tests.
- Validator rejects a made-up `$` amount, rejects bullets, and accepts a known-good text.
- Eligibility, including the Wednesday cutoff.
- The LLM call is mocked everywhere. After Gate B, generate recaps for 4 real past weeks and read them before turning the push on.

### Accounts tab

Balances, net worth and connection health. Full spec under UI and navigation → Accounts.

## UI and navigation

Same shell as axis: a bottom tab bar on mobile, a sidebar on desktop. The tab bar holds five; on a phone, Settings is the gear on Accounts. Pages are server components that read from `lib/queries`. The look is vault’s own (see Visual design): sections sit on the page with space between them, not inside a card each.

| Tab | Purpose |
| --- | --- |
| Home | “Am I OK?”: status, safe to spend, what’s coming, what needs attention |
| Activity | Every transaction; where categories and notes get edited |
| Spending | Where the money goes: a month by category and merchant, against usual, and month by month |
| Recurring | The subscription radar, plus an income summary |
| Accounts | Net worth, balances, card utilization, connection health |
| Settings | Thresholds, spending-cash accounts, notifications, linking, export |

### Home, top to bottom

1. **Status line.** “Synced 12 min ago.” If any item needs repair or is still backfilling, this becomes a banner with the action (Reconnect / “Backfilling history”). While the banner shows, safe to spend gets a “may be off” marker. Trust comes before the number.
2. **Safe to spend (hero).** One large number with “lasts ~18 days at your usual pace” beneath it, or “$X/day until Jan 2” if a next income date is set. Tapping it opens a breakdown sheet: cash by account, each committed bill with its date, then the buffer. If the number is negative it reads “Short by $X” and names the first bill that causes it.
3. **Needs attention.** Open rows from `alerts`, newest first, each dismissable. Pushes deep-link here. Without an inbox, an alert would exist only as a notification that’s easy to swipe away. Hidden when empty.
4. **Coming up.** A list or timeline of everything due in the next 30 days: card due dates, predicted subscription charges and other bills, with amounts. It’s the same rows as the breakdown sheet, ordered by date.
5. **This week’s pace.** “$312 spent so far, usually $280 by Wednesday,” where typical is the 8-week average for the same days of the week. One number and a thin bar, no chart. “See this month” opens Spending.
6. **Weekly recap.** Axis’s `WeeklyAiSummaryCard` pattern: pinned from Monday, collapsible, replaced the next week.

### Activity

Every transaction, searchable, and the one place where they get corrected. It reads like a ledger.

```
[ Search merchants, notes, amounts      ]
[All accounts ▾] [Category ▾] [This month ▾] [Transfers: shown]

December: $1,118 spent, 64 transactions

Thu, Dec 17                              $23.40
  DoorDash                                23.40
  Food and drink, Amex Gold 1004        Pending

Wed, Dec 16                              $61.15
  Trader Joe’s                            46.30
  Groceries, Chase Freedom 7761
  Chipotle                                14.85
  Food and drink, Amex Gold 1004
  Payment to Amex                        200.00   ← muted: card payment
  Transfer, Chase Checking 2210
  Zelle from Parents                     +300.00
  Income, Chase Checking 2210
```

**The list**
- Grouped by day, newest first. A charge’s day is when I made it (`spent_on`), not when it posted; the sheet shows both. Each day header shows that day’s `isSpending` total.
- **Row:** merchant name (condensed width, so long names fit), with category and account underneath. The amount is right-aligned on the decimal, cents in `ink-soft`.
- **Sign:** outflows are plain, while inflows and refunds carry a `+`. Color never means in or out (Visual design).
- **Pending** rows are in `ink-soft` and say “Pending.”
- **Transfers and card payments** are muted. The transfers control toggles them between shown and hidden.
- **Account label:** institution, the account’s display name and the last 4 digits of the mask (“Amex Gold 1004”). Full account numbers are never stored or shown.
- **No merchant logos in MVP.** Plaid supplies `logo_url`, but a column of colored brand logos fights the ledger look. A plain name scans faster.
- **Loading more:** 50 rows a page with keyset pagination on (`date desc, id`). The first page renders on the server; more load on scroll. Two years is a few thousand rows, so there’s no virtualization.

**Search and filters**
- **Search** covers merchant name, the bank’s raw description, and my notes, all with `ilike`. A query that looks like an amount (“14.85”) also matches amounts. Debounced by 250 ms.
- **Filters:**
  - account (multi-select)
  - effective category (multi-select)
  - date: this month, last month, last 90 days, or a custom range
  - flags: Pending, Has a note, AI-categorized, Refund expected
- **Filters live in the URL** (`?account=…&cat=…&from=…`). The back button works, and Home deep-links straight into a filtered view, e.g. a category in the recap’s numbers table.
- **When a filter is active**, a summary line above the list shows that filter’s total spent and how many transactions match.

**Transaction sheet** (opens over the list from the bottom when a row is tapped)

```
DoorDash                                   [Close]
$23.40
Thu, Dec 17, authorized Dec 17
Amex Gold 1004, pending

Category    Food and drink   (from bank data)  ›
Note        [ Add a note                     ]
Counts as   Spending  ○ Not spending
            (inflows: Income ○ Not income)

Bank description   DOORDASH*CHIPOTLE SAN FRAN
[ See all DoorDash charges ]
```

- **Category** opens a picker of the PFC primaries with plain names (“Food and drink”, not `FOOD_AND_DRINK`). Under the current category it says where it came from: “From bank data”, “Guessed by AI”, “Your rule” or “Changed by you”.
- **After a category change**, vault asks once: “Use Food and drink for every DoorDash charge?” with **Just this one** / **All DoorDash**. “All” writes `merchant_rules`, and past rows update through `v_transactions`. If v1’s Jaro-Winkler matcher finds similar merchant keys (“DOORDASH*CHIPOTLE”, “DD DOORDASH”), it adds “Also 3 similar merchants” with a checklist. That’s where the carried-over matcher earns its keep.
- **Counts as spending / not spending** is a new `spending_override`, mirroring `income_override`. It covers charges that will be paid back, like a group dinner I covered or a reimbursed expense. `isSpending` honors it before any category rule.
- **Refund** says whether I’m expecting money back, and by when: within a week, 2 weeks or 30 days. Not offered on transfers and card payments. See Refund tracker (M7).
- **Edits save immediately** with an Undo toast (“Category changed. Undo”). No Save button.
- **See all {merchant} charges** opens Activity filtered to that merchant: a cheap stand-in for the merchant pages deferred to v2.1.
- **Accessibility:** each row is a real `<button>` with a full label, e.g. “DoorDash, $23.40, Food and drink, Amex Gold 1004, pending”.

**Merchant key.** `merchant_key = normalize(merchant_name ?? name)`: lower-cased, with store numbers, trailing location codes and punctuation stripped. `merchant_rules`, `merchant_ai_categories`, `counterparty_aliases` and the search filter all use it. It’s pure and has tests against real messy descriptions from the Sandbox data.

**Empty states**
- No matches: “No transactions match these filters” with a **Clear filters** button.
- Nothing synced yet: points to Accounts, “Link a bank to see transactions.”

### Spending

One month at a time (`?month=2026-12`), back to the first transaction. Top to bottom:

1. **The month’s total**, against usual: “$140 more than usual by Dec 18.”
2. **Day by day.** The running total as a line, with usual dashed behind it.
3. **Categories.** Ranked bars in the one accent, never a multicolor pie. Each row opens Activity on exactly the charges it adds up.
4. **Top merchants.** The ten largest. Each opens its own page: total since the first charge, number of charges, average, and 12 months of bars. The transaction sheet links there too.
5. **Month by month.** Twelve months of spending as bars with income as a line across each, filterable by category.

**Rules**
- **Usual** is the average of up to 6 earlier whole months. A month still going is compared through the same day of those months. It takes at least 2 whole months, and a month the bank history starts partway through isn’t averaged. The v1 import isn’t either: it’s one card.
- **One day rule for every tab.** Recurring used to put a charge in the month it was authorized while Activity filtered by the day it posted, so a total could differ from the list it linked to. Both now use `spent_on`. An integration test checks every category total against its Activity list.
- **Groceries are apart from other food.** Plaid’s primary puts them together. Only totals and Activity’s filter use the split; edits and rules still pick a primary, so a charge moved into Food and drink by hand counts as “Restaurants and other food” unless Plaid’s own detail says groceries.
- **Totals are summed in TypeScript, not SQL**, through the shared `isSpending`. A second copy of the rules in SQL could disagree with it.
- **Charts** read out the picked point in words above the plot (hover, drag, tap or arrow keys), and each has a table.

### Recurring

The subscription radar. The header shows the total per month and per year. Below it is the list sorted by yearly cost, with price up / new / quiet flags and a keep/review toggle. An **Income** section at the bottom shows the last 3 months of `isIncome` deposits grouped by source (parents, direct deposits, other), with each month’s income set against its spending. Tapping a deposit can mark it “not income” (a refund, or a move between my own accounts the 3-day rule missed). That mark is saved as an override. Person-to-person sources can be given an alias (“Parents”), saved in `counterparty_aliases`. The recap uses the alias instead of the name on the transfer.

### Accounts

Where the money is, and whether every connection is healthy.

```
Net worth
$6,799
Up $240 since Nov 17

Cash                 2,140.55
Investments          5,258.00
Owed on cards         −599.15

[Amex needs reconnecting. Reconnect]        ← only when broken

Chase                       Synced 12 min ago
  Checking 2210                    1,904.12
    Counts toward safe to spend
  Freedom 7761                       −86.40
    ▮▮░░░░░░░░ 3% of $3,000. Statement paid Dec 3

American Express           Synced 14 min ago
  Gold 1004                         −512.75
    ▮▮░░░░░░░░ 17% of $3,000. $486.20 due Dec 22

Bank of America             Synced 12 min ago
  Savings 5530                       236.43

Fidelity                    Prices as of Dec 16 close
  Brokerage 8812                    5,258.00
    23 holdings ›

4 of 10 connections used, 2 held in reserve
[Sync now]   [Link an institution]
```

**Net worth block**
- **Net worth** = cash (all depository accounts, not only spending cash) + investments − card balances − loans. Hidden accounts are left out.
- It’s set in the wide width at 40 px, deliberately smaller than Home’s hero. Safe to spend stays the main number in the app.
- **Change line:** “Up $240 since Nov 17”, from `balance_snapshots` 30 days back. Until 30 days of snapshots exist: “History starts Dec 20” (the day M2’s snapshot cron job began).
- **Net worth over time:** a line of up to a year of daily snapshots, once 30 days exist (around Jan 17, 2027), ending at today’s live number.
- **Breakdown:** a three-row table (cash, investments, owed on cards) instead of a meta line.

**Connection health**
- A banner per Item that needs attention, above the groups: `needs_repair` → **Reconnect** (update mode, no new slot); `NEW_ACCOUNTS_AVAILABLE` → **Add account**; backfilling → “Loading 2 years of history”.
- The same banner appears on Home’s status line.

**Institution groups.** The header shows the institution name, plus its sync state on the right (“Synced 12 min ago”, “Prices as of Dec 16 close” for investments, or “Needs reconnecting” in `alert` with the action).
- **Checking and savings:** available balance. If the current balance differs, it shows in the account sheet. Spending-cash accounts carry “Counts toward safe to spend.”
- **Credit cards:** amount owed, including pending charges, matching safe to spend’s “owed on cards.”
  - Under it: a utilization bar against the limit, with a tick at the alert threshold (30%), plus the statement state: “$486.20 due Dec 22”, “Statement paid Dec 3” or “Overdue” in `alert`.
  - The bar turns `warn` only when utilization is over the threshold *and* the statement closes within 5 days. That matches the alert, so the bar never cries wolf mid-cycle.
- **Investments:** total value and holding count. Tapping opens a **holdings sheet** sorted by value, showing name, ticker, quantity, value, and gain vs. cost basis when Plaid has it. That’s the minimal Fidelity view; the deep dive is still v2.1.
- **Hidden accounts** collapse into one “2 hidden accounts” row at the end of their group.

**Account sheet** (opens when an account is tapped)
- Display name (editable; defaults to Plaid’s `name`), official name, last 4 of the mask, type.
- Toggles: **Counts toward safe to spend** (checking and savings only) and **Hide this account**.
- **See transactions** opens Activity filtered to that account.
- A balance-history line chart appears once 30 days of snapshots exist. Until then the space shows nothing; no empty chart.

**Actions at the bottom**
- **Sync now:**
  - calls `/transactions/refresh` for every Item, which asks Plaid to check the bank now. Refresh is in the Trial bundle. The new data arrives through the usual `SYNC_UPDATES_AVAILABLE` webhook;
  - also runs `syncItem` right away for anything Plaid already has;
  - has a cooldown of 1 hour per Item (`plaid_items.refresh_requested_at`). During it the button says “Synced just now” and only re-runs `syncItem`.
- **Link an institution** moves here from Settings, next to the slot meter it spends from. The slot confirmation from the linking flow still applies.
- **Slot meter:** “4 of 10 connections used, 2 held in reserve.”

### Settings

- Spending-cash accounts
- Buffer, bills horizon, optional next income date
- Alert thresholds
- Quiet hours
- A toggle for each alert type
- Data export
- Sign out

### Empty, first-run and offline states

- **No items:** Home shows only “Link your first bank.”
- **Backfilling:** safe to spend is hidden until every linked Item with transactions has `historical_update_complete` and the recurring streams have loaded. Without them, the runway and committed bills would be wrong. Until then it reads “Learning your bills; ready after the first full sync.” A number built on half the data is worse than no number.
- **Offline:** the last cached dashboard, labeled “Offline, as of 9:14 am.”

## Visual design

Vault shares axis’s **structure** (nav, safe areas, touch targets, focus rings) but not its **look**. Axis is near-black glass cards, SF Pro/Geist, a blue accent and uppercase tracked labels. That’s a common default, and money deserves its own identity. The look comes from the subject: vaults and banknotes, meaning brushed steel, brass hardware, engraved ink and ledger columns.

### The one memorable thing: the runway strip

The hero isn’t just a big number. Under safe to spend sits a **strip of 30 day-ticks**, one per day of the bills horizon:
- Ticks are filled up to the day the money runs out at my usual pace.
- Each upcoming bill is a notch under its day. Bills are already subtracted before the runway is worked out, so a notch past the filled ticks is covered. It shows when money leaves, not a warning.

So “am I OK?”, “how long does it last?” and “what’s coming?” are answered by one shape. Tapping a notch names the bill, and tapping the number opens the breakdown.

```
Synced 12 min ago

$1,284
Safe to spend. Lasts about 18 days.

▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▯▯▯▯▯▯▯▯▯▯▯▯
   ╵Spotify      ╵Amex due        ╵Phone
Today                         Jan 16
```

State is shown by the strip’s color **and** a word, never color alone:

| State | Rule | Strip | Words |
| --- | --- | --- | --- |
| Comfortable | Runway ≥ 14 days | Accent | “Lasts about 18 days” |
| Tight | Runway < 7 days | Warning | “Tight: lasts about 4 days at your usual pace” |
| Short | Safe to spend < 0 | Alert; no filled ticks | “Short by $120 before Amex is due” |

Everything else stays quiet so the strip carries the screen.

### Direction: Security paper (light), chosen Dec 17, 2026

The look of a check or banknote: cool green-grey paper, engraved blue-green ink, and one faint guilloche (a fine engraved rosette) behind the hero and nowhere else. Mockup: [Vault v2 home screen directions](https://claude.ai/artifact/FhTZH4wh9pix9QmdiER5hD), artboard B.

| Token | Hex | Use |
| --- | --- | --- |
| `ground` | `#E6EBE5` | Page (cool sage paper, deliberately not cream) |
| `raised` | `#F4F6F2` | Sheets, inputs, buttons |
| `ink` | `#1C2B2A` | Numbers, primary text |
| `ink-soft` | `#4F615C` | Secondary text, cents, dates |
| `intaglio` | `#4E3F86` | Runway strip, active tab, links, focus ring, guilloche (at 14% opacity). The one accent |
| `warn` / `alert` | `#935414` / `#A63A2E` | Tight / short states only |
| `tick-empty` | `#C9D1C8` | Unfilled runway ticks, track of the pace bar |
| `rule` / `rule-soft` | `#CDD5CC` / `#D6DDD5` | Section hairlines / row dividers |
| `nav` | `#DDE3DC` | Bottom tab bar |

Every text color was checked against `ground` and `raised` and meets WCAG AA (4.5:1 or better). The lowest is `warn` on `ground` at 4.9:1.

- **PWA chrome:** in `manifest.json`, `theme_color` and `background_color` are `#E6EBE5`, so the splash screen matches the paper. A manifest has one set of colors, so the splash stays light in dark mode; the browser bar follows the mode (`viewport.themeColor`).
- **Dark mode: steel (built Dec 25, 2026).** The rejected steel direction’s ground and ink, with intaglio lightened for dark backgrounds instead of brass, so it’s one identity in both modes. It follows the device; there’s no switch in Vault.

  | Token | Dark | Token | Dark |
  | --- | --- | --- | --- |
  | `ground` | `#15191C` | `warn` / `alert` | `#D79A55` / `#E77F70` |
  | `raised` | `#1F2529` | `tick-empty` | `#343C41` |
  | `ink` | `#E7E9E4` | `rule` / `rule-soft` | `#293136` / `#232A2E` |
  | `ink-soft` | `#A2ADA9` | `nav` | `#1A1F23` |
  | `intaglio` | `#9C8CDD` | `button-edge` | `#3A4449` |

  - **Both modes live in `globals.css` as variables** and Tailwind only names them, so no component says which mode it’s in. A unit test holds every text color to 4.5:1 on every surface in both modes, and the offline page and browser bar (which can’t use the variables) to the same values. axe runs on every page in dark too.
  - **The scrim behind a sheet is its own token.** It was ink at 30%, which in dark would have lightened the page.
  - The service worker’s cache version went up, because the offline page is only cached when a new worker installs.

### Typography

- **One family: Mona Sans** (GitHub, SIL OFL, free, self-hosted through `next/font/local`). It’s variable in both weight *and width*, so hierarchy comes from width instead of a second typeface:
  - the hero number is set **wide and heavy**;
  - body text is normal width;
  - dense ledger rows use the condensed width, so long merchant names fit on a phone.
- **All money uses tabular figures** (`font-variant-numeric: tabular-nums`), so columns line up on the decimal point. **Checked in M0 (Dec 17, 2026), Mona Sans v2.0.27:** the upright variable font has `tnum`, but its tabular digits are only near-equal: the widths spread by 0.6–1.6% of the em depending on the instance (zero is the widest), which is about 0.1–0.25 px per digit at 16 px. Martian Grotesk is **not** a valid fallback: its variable font (v1.0.0) has no `tnum` at all. So vault keeps Mona Sans and right-aligns amounts on their cents span; recheck the drift on real ledger rows in M3.
- **Font file:** the official `MonaSansVF[wdth,opsz,wght].woff2` from the release, shipped unmodified. Mona Sans's OFL reserves the name "Mona", and a subset counts as a Modified Version, so vault doesn't subset it (308 KB, cached once).
- No monospace, no uppercase labels, no letter-spaced eyebrows. Sentence case everywhere.
- Scale (mobile): hero 64/1.0, section titles 20/1.3, body 16/1.5, secondary 14/1.45. Body lines stay under 70 characters on desktop.

### Money on screen

- **The hero shows whole dollars.** Lists show cents in `ink-soft`, decimal-aligned.
- **Color never means in or out.** Outflows are plain (`42.10`). Inflows carry a sign (`+300.00`). Red and green on every row would turn the screen into noise and weaken the warning colors, which are kept for state.
- **Pending** rows use `ink-soft` and say “Pending.” Transfers and card payments are shown muted, matching the Activity spec.
- **Screen readers** get the full sentence: `aria-label="$1,284 safe to spend, lasts about 18 days"`.

### Surfaces and layout

- **No card stack.** Home sections sit directly on `ground`, left-aligned, separated by space and one hairline between groups. Only things that float (the breakdown sheet, transaction detail, the recap’s numbers table) are raised surfaces with a radius. That way radius means “this sits on top.”
- Activity reads like a ledger: a date gutter on the left, merchant in the middle, amount right-aligned on the decimal.
- **Desktop (built Dec 25, 2026).** From 1120 px (`wide` in `tailwind.config.ts`) a page fills the window beside the sidebar, up to 88rem, then centers. Below that it’s the phone’s one column.
  - **Two columns, in the phone’s reading order** (`.page-columns` and `.page-side` in `globals.css`), so nothing is reordered for a screen reader or the Tab key beyond which column comes first.

    | Page | Across the top | Left | Right |
    | --- | --- | --- | --- |
    | Home | Status, safe to spend and the runway strip | Needs attention, coming up | Pace, recap |
    | Spending | Month and total | Day by day, month by month | Categories, merchants |
    | Merchant | Name | Total and facts | Month by month |
    | Recurring | | Subscriptions and bills | Income |
    | Accounts | | Net worth, connections | Banners, institutions |
    | Settings | | Safe to spend and alerts | Notifications, data, account |

  - **Activity is one wide ledger instead:** search and filters in one row, dates and day totals in the gutter, and each transaction on one line.
  - Loading placeholders use the same columns. `e2e/desktop.spec.ts` checks the layout at 1000, 1120, 1440 and 2560 px.
- No glass, blur or gradient washes. Axis’s `backdrop-filter` surfaces are left behind, which is also cheaper on the phone.

### Motion

- **One orchestrated moment:** on the first open after a sync, the runway ticks fill left to right (about 400 ms). Nothing else animates by itself.
- **Motion that answers an action:** sheets slide up from the bottom. After “Sync now” the strip refills. Dismissing an alert collapses its row.
- `prefers-reduced-motion` turns all of it into instant changes.

### Carried over from axis

Touch targets of at least 44 px, safe-area padding, the visible focus ring (recolored to `intaglio`), and `-webkit-tap-highlight` off. **Not** carried over:
- axis’s per-class mobile contrast overrides (`.text-white\/40 { … }`). Vault’s `ink-soft` token meets contrast from the start;
- `user-select: none` on everything. Amounts and merchant names should be copyable.

**App icon:** a plain vault-door dial engraved in `intaglio` on `ground`, echoing the guilloche. No letters.

## Bootstrapping from axis

**Copy, don’t share.** Files are copied once from axis at a fixed commit and then allowed to drift. Sharing about 1.5k lines of plumbing between two single-user apps through a package or monorepo would cost more in versioning and coupled deploys than porting a fix by hand now and then. `docs/axis-port.md` records the axis commit (`4aa8b3c` as of Dec 17, 2026) and every file taken, so a later axis fix can be diffed and ported.

**Repo.** Keep `calebyhan/vault`. v1 stays reachable at tag `v1.0.2` and on a `v1` branch, and its GitHub Releases stay attached to their tags, so the download links keep working. v2 is built on a `v2` branch from a clean tree, while `main` keeps serving v1. When M0’s done check passes, `v2` merges into `main` through a pull request, so CI runs on the switch. From then on `main` is v2. The only files that carry over are `prompt-builder.ts` and `similarity-matcher.ts`, both moved into `lib/ai` and `lib/finance`.

### What comes over, and how

**Copy as-is** (rename axis → vault, nothing else)

| File | Why |
| --- | --- |
| `lib/supabase/client.ts`, `server.ts` | Browser, server and admin (secret key) clients. Already on the new publishable and secret keys |
| `lib/time-zone.ts`, `dates.ts`, `format-relative-time.ts` | Generic. “Synced 12 min ago,” quiet hours and week boundaries all need them |
| `lib/pwa/push-subscription.ts`, `api/notifications/subscriptions/route.ts` | Push subscribe and unsubscribe, unchanged |
| `components/pwa/ServiceWorkerRegistration.tsx`, `OfflineBanner.tsx` | Service worker registration in production only, plus the offline banner |
| `components/nav/*`, `app/(tabs)/layout.tsx` | Bottom tab bar, sidebar and transitions. Only the tab list changes |
| `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs`, `tailwind.config.ts`, `vitest.config.ts`, `next.config.ts` | Same toolchain. Vitest’s coverage list gets pointed at `lib/finance` |

**Adapt**

| File | Change |
| --- | --- |
| `proxy.ts` | Add the `ALLOWED_USER_ID` check: any other session is signed out and gets a 403. If the env var is missing in production, **fail closed**. Public paths become `/login`, `/auth/callback`, `/api/plaid/webhook` and `/api/cron/*`. Drop Strava and `/api/v1`. A signed-out request to any other `/api/*` route gets a 401, not a redirect to `/login` |
| `lib/env.ts` | Swap the Strava getters for `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV`, `TOKEN_ENCRYPTION_KEY`, `ALLOWED_USER_ID`, `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL`. **Refuse `PLAID_ENV=production` unless `VERCEL_ENV=production`**, so a local `npm run dev` can never link a real bank and use up a slot |
| `auth/callback/route.ts`, `login/page.tsx` | Keep Google sign-in and `sanitizeNextPath`. Drop the onboarding redirect. Sign out right away if `user.id !== ALLOWED_USER_ID` |
| `api/notifications/cron/route.ts` → `api/cron/[job]/route.ts` | One route for `snapshot` (daily), `notifications` (every 15 min; it also runs the recap check and AI categorization batches) and `recap` (a manual trigger, not scheduled). Keep axis’s “no secret in production means reject.” Switch the bearer comparison to `crypto.timingSafeEqual` |
| `lib/notifications/send.ts` | Swap axis’s notification kinds for vault’s alert types. Delivery writes to `alerts` (axis’s `notification_events` already has dedupe + title/body/url; vault adds `payload` and `dismissed_at`). Add quiet hours. **In M0** it only delivers a push (the test push needs nothing more); writing to `alerts` lands with that table in M1 and the alert runner in M3. Quiet hours already exist as a tested pure helper |
| `public/sw.js`, `manifest.json`, `offline.html`, icons | Cache names become `vault-pwa-v1`. **Never cache `/api/plaid/*`.** Clear every cache on sign-out (axis already has a clear-cache message). Push and notification-click handlers stay as they are |
| `lib/gemini/usage.ts` → `lib/ai/usage.ts` | Keep `ai_usage_events` logging and the rolling-window usage summary. Swap the rate limits for Groq’s free-tier limits |
| Migrations | A fresh numbered set, not axis’s 51. Reuse the shapes of 030 (`push_subscriptions`, `notification_preferences`) and 046 (`ai_usage_events`), plus the RLS and explicit-grants pattern from 011/013/017: `authenticated` and `service_role` get grants on every table |

**Patterns only** (read for structure, write new code)

- `lib/notifications/scheduled.ts`: the runner shape (build candidate → dedupe → respect preferences → send). The 538 lines are all axis-specific. It also re-implements zoned-time helpers that `time-zone.ts` already has; vault uses only `time-zone.ts`.
- `lib/data-portability.ts`: the table list plus JSON/CSV export. Vault’s list leaves out `plaid_items` completely, and an encrypted token never belongs in an export.
- `lib/ai/summary-eligibility.ts` and `WeeklyAiSummaryCard`: the idea and the card layout.
- `lib/gemini/client.ts`: its error classes and the usage-logging hook. The client itself is Gemini-specific, and the API key comes from an env var, not a database column (axis keeps it in plain text in `profiles.gemini_api_key`).

**Leave behind**

- `next-pwa` and `@supabase/auth-helpers-nextjs`: listed in axis’s `package.json` but never imported. auth-helpers is deprecated.
- `strava-v3`, `leaflet`/`react-leaflet` (until the spending map), `fuse.js` (Postgres `ilike` is enough for Activity search), and `idb` (vault has no drafts to autosave).
- Onboarding, coach, API tokens (until axis crossover), and every Strava file.

**Day-1 dependencies:** `next`, `react`, `react-dom`, `@supabase/ssr`, `@supabase/supabase-js`, `plaid`, `web-push`, `zod`, `recharts` and `server-only`, with dev tooling as in axis. Install each at its current stable major on bootstrap day and check compatibility. Axis’s majors aren’t pinned, for example zod 3, and the ported code is small enough to adjust.

Installed Dec 17, 2026: Next 16.5, React 19.3, `@supabase/ssr` 0.12, `@supabase/supabase-js` 2.120, Plaid 52, zod 4, Recharts 3, **web-push 4** (now ESM with named exports only, so axis’s `import webpush from "web-push"` became named imports). Dev tooling stays on axis’s majors except where that major is dead: **ESLint 10** (9 is end-of-life), TypeScript 5.9 (TypeScript 7 is out, but `eslint-config-next` allows only `<6.1`), Tailwind 3.4 (so axis’s `tailwind.config.ts` still applies), Vitest 4. Node 24 (`.nvmrc`).

### AI provider: free, and doesn’t train on my data

Vault has to cost $0, which rules out Gemini. Axis uses Gemini’s free tier, but Google’s current terms (effective Mar 23, 2026) say free-tier prompts may be used to improve Google products and read by human reviewers, and they tell users not to send personal information. Only a billing-enabled project avoids that, and a billing-enabled project isn’t free. Options checked Dec 17, 2026:

| Provider | Free? | Trains on prompts? | Verdict |
| --- | --- | --- | --- |
| **Groq** | Yes, ongoing free tier (10 requests/min, 100/day per model) | No. Services Agreement §4.2: Groq “is not permitted to use Inputs or Outputs for training or fine-tuning”; the agreement makes no exception for free use. Inference data isn’t retained by default; abuse-monitoring logs can be kept up to 30 days unless Zero Data Retention is on | **Use this.** Turn ZDR on |
| Cloudflare Workers AI | Yes, 10,000 Neurons/day on the free plan | Reported not to train on customer content | Backup |
| Mistral (Experiment plan) | Yes | Yes by default; opt-out toggle in the Admin Console | Backup, with the opt-out turned on |
| Gemini free tier | Yes | Yes, and humans may review | Rejected |
| Cerebras | No ongoing free tier now, only one-time trial credits | | Rejected |

Groq’s claims were checked against its own pages on Dec 18, 2026: the Services Agreement (last modified June 22, 2026), “Your Data” in the docs, and the privacy policy, which defers API data to the agreement. ZDR is switched on at console.groq.com/settings/data-controls; it only disables Batch and fine-tuning, which Vault doesn’t use. The Cloudflare claim is still from third-party summaries.

**Design so the provider doesn’t matter:**
- Groq, Cloudflare and Mistral all expose OpenAI-compatible chat endpoints. So `lib/ai/llm.ts` is one plain `fetch` to `${LLM_BASE_URL}/chat/completions`, configured by `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL`. No SDK. Switching providers means changing env vars, not code.
- **Deterministic fallback.** `lib/finance` already computes every fact the recap uses, so the recap card falls back to a templated version when the LLM call fails or hits a rate limit: top category change, biggest merchant, subscription changes. A free tier’s outage or a policy change never breaks Monday’s card.
- Both the recap and the low-confidence categorization fallback send only what the Security section allows: no account numbers, masks or balances tied to account names.

### End of M0: what the repo contains

```
src/
  proxy.ts
  app/
    layout.tsx  globals.css  page.tsx (→ /home)
    login/  auth/callback/
    (tabs)/layout.tsx  home/  activity/  recurring/  accounts/  settings/   (placeholders; settings has push toggle + “Send test push”)
    api/notifications/subscriptions/
  components/nav/  components/pwa/
  lib/env.ts  lib/supabase/  lib/notifications/send.ts  lib/pwa/  lib/time-zone.ts  lib/dates.ts
public/sw.js  manifest.json  offline.html  icons/
supabase/migrations/001_push_and_preferences.sql
docs/axis-port.md
```

Plus one Vitest test for the proxy’s allow-list logic, pulled out into a pure function so it can be tested, and CI running from the first commit (see Testing strategy).

### Environment variables

| When | Variables | Notes |
| --- | --- | --- |
| M0 | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `NEXT_PUBLIC_APP_URL`, `ALLOWED_USER_ID`, `NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT`, `CRON_SECRET` | New VAPID keys and a new cron secret. Nothing reused from axis |
| M1 | `PLAID_CLIENT_ID`, `PLAID_SECRET` (Sandbox), `PLAID_ENV=sandbox`, `TOKEN_ENCRYPTION_KEY` | 32 random bytes, base64 |
| M2 | Production `PLAID_SECRET`, `PLAID_ENV=production` | Vercel **Production** scope only. Preview and Development stay on Sandbox |
| M4 | `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | Groq to start. Turn on Zero Data Retention in Groq’s Data Controls |

### First sign-in order

`ALLOWED_USER_ID` doesn’t exist until I’ve signed in once, so the first deploy follows this order:
1. Turn on the Google provider with sign-ups allowed, and deploy without `ALLOWED_USER_ID`. The proxy fails closed, so nothing past the login page is reachable.
2. Sign in once, then copy my user id from Supabase → Authentication → Users.
3. Set `ALLOWED_USER_ID`, turn off sign-ups, and redeploy.

**Local webhooks:** ngrok, as axis does. In Sandbox, `/sandbox/item/fire_webhook` triggers any webhook on demand, so M1 doesn’t have to wait for Plaid.

## Testing strategy

Four layers, cheapest first. Everything runs free: Vitest, the local Supabase stack in Docker, Plaid Sandbox, Playwright and GitHub Actions (unlimited for public repos). Axis has 21 pure unit-test files and nothing else. Vault keeps that habit for its calculators and adds the three layers axis never needed, because vault has a sync engine, database functions and a bank on the other end.

### Rule zero: the repo is public, so no real money data in it

`calebyhan/vault` is a **public** repository. Every fixture, seed, snapshot and recorded Plaid response is **synthetic or Sandbox-generated**. Never commit:
- a response recorded from Production;
- a real merchant list exported from my data;
- a screenshot of the real app;
- an `.env*` file.

Bugs found against real data (for example at Gate B) become tests by **re-creating the shape** with made-up names and amounts. Two guards:
- `.gitignore` covers `.env*`, `/recordings-prod/` and `*.local.json`;
- a CI step fails if anything under `src/test/fixtures/` contains a real-looking 16-digit account number or a token prefixed `access-production`.

### Layer 1: unit tests (Vitest, every commit)

Pure functions with no I/O. This is where most of the tests live.

| Area | What’s tested |
| --- | --- |
| `lib/finance` | `isSpending` and `isIncome` (every PFC edge: refunds, card payments, own-account transfers matched within 3 days, overrides), safe to spend and runway, owed on cards with pending charges, radar flags (price up, new, quiet), every alert trigger and its dedupe key, `merchant_key` normalization against messy bank descriptions |
| `lib/ai` | `recap-facts`, `rankHighlights`, template snapshots, the validator (made-up `$` rejected, bullets rejected, good text accepted), eligibility (including the Wednesday cutoff), and building the categorization batch |
| Plumbing | AES-GCM encrypt → decrypt round trip, tamper detection and wrong-key failure. Plaid webhook JWT verification: valid, wrong key, body-hash mismatch, older than 5 min. The `PLAID_ENV`/`VERCEL_ENV` guard, the proxy allow-list, the cron bearer check, log redaction (no `access-` or `public-` tokens survive) |

- **Time is injected.** Every function that cares about “now” takes a `now` argument. The suite runs with `TZ=UTC` and has explicit `America/New_York` cases on the DST weeks (Mar 8 and Nov 1, 2026), which test recap week boundaries, quiet hours and “due within 3 days.”
- **Property tests** with `fast-check` (free) for the money math:
  - adding a spending charge never increases safe to spend;
  - a refund never decreases it;
  - `isSpending` and `isIncome` are never both true for one transaction;
  - cents in equals cents out across `toCents()` and formatting.
- **Shared scenario.** `src/test/factories.ts` (`makeTx`, `makeAccount`, `makeStream`, …) plus **one synthetic scenario**, “a college student’s two months”:
  - parents’ Zelle deposits and an irregular direct deposit;
  - DoorDash runs and a Spotify price increase;
  - an Amex statement and a pending → posted charge;
  - a refund and a card payment.

  Finance tests, recap tests, the database seed and the E2E seed all derive from it, so every layer agrees on what “normal” is.
- **Coverage:** ≥ 90% lines and branches on `lib/finance/**` and `lib/ai/**`, enforced through the `vitest.config.ts` coverage list as in axis. UI and route code isn’t held to a number.

### Layer 2: database tests (pgTAP on local Supabase, every commit)

`supabase start` runs Postgres locally in Docker, and `supabase test db` runs pgTAP files from `supabase/tests/`. These cover what can’t be faked in TypeScript:

- **`apply_transactions_sync`:**
  - added, modified and removed are applied in one transaction, along with the cursor;
  - edits are copied from a pending row to its posted row **before** the delete;
  - re-applying the same batch changes nothing;
  - a failure halfway leaves the old cursor and old rows untouched.
- **The lease:** two concurrent acquire attempts, and only one wins.
- **RLS:**
  - as `authenticated` with my user id, every table is readable;
  - as another user id, nothing is;
  - as `anon`, nothing is;
  - `plaid_items.access_token_enc` can’t be read by `authenticated` at all, only by the service role.
- **`v_transactions`:** precedence of the effective category (override → merchant rule → AI guess for low confidence → PFC), and the overrides for spending and income.
- **Slot guard:** the unique `(user_id, institution_id)` constraint, and the row count includes revoked items.

### Layer 3: sync engine (record and replay in CI, live Sandbox nightly)

The sync engine is where silent data bugs would live, so it’s tested twice.

**Record/replay (every commit).** `scripts/record-sandbox.ts` runs real Plaid **Sandbox** flows and saves the responses under `src/test/fixtures/plaid/`. These flows are:
- `/sandbox/public_token/create`, which skips the Link UI;
- `user_transactions_dynamic`, for pending → posted and recurring streams;
- `/sandbox/item/reset_login`.

Sandbox data is fake, so committing it is safe. Tests run `syncItem` against a mocked Plaid client that replays those files into local Supabase:
- a full backfill across several pages;
- a `TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION` injected on page 2: syncItem must restart from the original cursor;
- pending → posted with an override and a note;
- `ITEM_LOGIN_REQUIRED` → `needs_repair` and an alert row;
- three simultaneous triggers: one apply plus one follow-up;
- the 240 s time-budget checkpoint;
- a duplicate institution at exchange: no exchange happens.

**Webhook fixture.** Capture one real Sandbox webhook (headers and body) once through ngrok and commit it. The test verifies it with an injected clock, so the real ES256 signature path is tested in CI without Plaid being reachable.

**Live Sandbox (nightly + manual).** A scheduled GitHub Actions job (`workflow_dispatch` + nightly cron) runs the same flows against Plaid Sandbox for real, using **Sandbox-only** keys stored as Actions secrets. It catches a Plaid API change before it reaches Production. It’s never a required check on pull requests, because tests that depend on an outside service stay out of the critical path. Sandbox endpoints were checked against Plaid’s docs on Dec 18, 2026 (see “Sandbox facts” under Plaid integration).

### Layer 4: end-to-end and accessibility (Playwright, on pull requests to `main`)

A small set, run on a **390 × 844** phone viewport against `next build && next start`. The setup:
- local Supabase seeded from the shared scenario;
- a local-only email/password test user, with `ALLOWED_USER_ID` set to it. Google OAuth isn’t automatable, and the password provider is **never enabled** in the production project.

| Smoke test | Checks |
| --- | --- |
| Proxy | Signed out → `/login`. A different user’s session → signed out and 403 |
| Home | The hero matches the scenario’s expected safe to spend to the cent. Tapping it opens the breakdown. The strip’s filled ticks match the runway |
| Activity | `?cat=FOOD_AND_DRINK` filters. A category edit persists after reload. Undo works |
| Accounts | Net worth = cash + investments − owed. The slot meter reads from the seed |
| Recap | With the LLM mocked to fail, the card shows the template text and “Template” |

Every smoke test also runs `@axe-core/playwright` (free) and fails on any serious or critical violation. That backs up the contrast and labeling rules from Visual design.

### What stays manual

- **Gate A and Gate B checklists:** Gate A is mostly automated by layers 2–3. Gate B compares against the bank sites and can’t be automated.
- **On a real iPhone,** once per milestone: install to the home screen, receive a push, deep-link from the push, offline launch, and quiet hours holding an alert.
- **Recaps:** read 4 generated recaps before the push is switched on (M4).
- **React review:** run `npx -y react-doctor@latest . --verbose --diff` after React changes, per my global guidelines.

### CI (GitHub Actions)

| Workflow | Trigger | Steps | Required? |
| --- | --- | --- | --- |
| `ci.yml` | Push and pull request | `npm ci` → lint → `tsc --noEmit` → Vitest with coverage → fixture leak check → `supabase start` + `supabase test db` → record/replay sync tests → `next build` | Yes |
| `e2e.yml` | Pull request to `main` | Build + seeded local Supabase → Playwright smoke + axe | Yes |
| `sandbox-live.yml` | Nightly + manual | Live Plaid Sandbox flows | No (it opens an issue when it fails) |

Production keys never reach CI. The only Plaid secrets in GitHub are Sandbox keys.

**Bug fix rule:** every fix ships with a test that failed before it, in the lowest layer that can reproduce it. A real-data bug is re-created synthetically (Rule zero).

**Added dev dependencies:** `fast-check`, `@playwright/test`, `@axe-core/playwright`. All free; check their current versions when installing.

## Milestones and build order

The build runs in five milestones. The one that spends Trial slots (M2) waits until the whole sync path has been tested in Sandbox.

*Diagram: Nothing touches Production until the Sandbox gate passes (build order · 5 milestones, 2 gates)*

M0 and M1 can be built and thrown away freely. From M2 on, every linked Item is permanent, so the gate before it is the most important checkpoint in the plan.

**M0: Accounts and shell** (nothing here touches bank data)

- Plaid: create a new team (US). Teams created after Apr 15, 2026 should get the Trial plan. Confirm the Dashboard says Trial and not Limited Production before going further. *Done Dec 17: the OAuth institutions tab shows Trial’s “Automatic bank access” and lists no institutions to check. Fidelity can’t be requested on Trial (Institutions and slot plan).*
- On the `v2` branch (`v1` already preserves v1): clear the v1 tree, then port the axis shell following “Bootstrapping from axis”: Next.js, PWA, Google sign-in, `ALLOWED_USER_ID` in `proxy.ts`, Web Push, cron auth. Write `docs/axis-port.md`.
- New Vercel project. Follow the first sign-in order.
- New Supabase project with sign-ups turned off after my user exists.
- GitHub Actions CI (lint, typecheck, unit tests, build) and the `.gitignore` and fixture rules from Testing strategy, before any Plaid code exists.
- Done when: I can sign in on my phone as the only user, the app installs to the home screen, a test push arrives, and CI is green. Then merge `v2` into `main` by pull request.

**M1: Sync engine in Sandbox**

- Migrations for the whole schema, `lib/crypto`, `lib/plaid` (`server-only`), link/exchange routes, `syncItem` with the lease and `apply_transactions_sync`, webhook verification, update mode, and the accounts tab with the slot meter.
- Use Sandbox’s `user_transactions_dynamic` to test pending → posted and recurring streams, and `/sandbox/item/reset_login` to test repair.
- Testing layers 2 and 3 land here: pgTAP for `apply_transactions_sync`, the lease and RLS; `record-sandbox.ts` plus the replay tests; the captured webhook fixture; the nightly live-Sandbox workflow. Gate A’s checklist should be almost entirely green CI.

**Gate A: Sandbox gate** (all must pass before any Production key exists). **Confirmed Dec 18, 2026**, with evidence from CI, the recorded Sandbox replays and `npm run e2e:live`.

- [x] A fresh link backfills, and `historical_update_complete` flips to true from the webhook
- [x] Running `syncItem` twice in a row changes no rows
- [x] Mutation-during-pagination restarts from the original cursor (unit test with a mocked client)
- [x] Three simultaneous triggers result in one apply and one follow-up run, never a double apply
- [x] A pending charge with an override and a note keeps both after it posts
- [x] `reset_login` → `needs_repair` → push → Reconnect in update mode fixes it, and the item count is unchanged
- [x] Linking an institution that’s already linked is refused. The slot guard refuses at 8.
- [x] A webhook with a bad or stale `Plaid-Verification` JWT is rejected before any database access
- [x] Access tokens are encrypted in the database, never in the client bundle (a client import fails the build), and never in logs

**M2: Production linking**

- Set Production env vars on Vercel only. Link Chase and compare a full month of transactions and the balances with the bank’s site. Then link Amex and BofA, and Fidelity once access is granted.
- Start the daily `balance_snapshots` cron job here, not in M3, because the net worth line in the recap needs history to compare against.
  *Progress (Dec 18, 2026):*
  - Production keys are set in Vercel (Production scope only). Chase is linked, and a month of its transactions and its balances match the bank's site. Amex, BofA and Fidelity are linked: 4 of 10 slots used.
  - The snapshot job is scheduled on cron-job.org, and its first run wrote a row.
  - Found in Production: `NEXT_PUBLIC_APP_URL` was blank in Vercel. The webhook URL needs it, so link-token creation failed before reaching Plaid, with no Item and no slot used. Fixed by setting it to the production URL. Next.js inlines `NEXT_PUBLIC_*` at build time, so it needed a redeploy.
  *Built in M2 (Dec 18, 2026):*
  - `POST /api/cron/snapshot` answers 202 at once and does the work in `after()`. Syncing every Item can take longer than a cron service waits; results and failures go to the function log.
  - It first runs `syncItem` on every `ok` Item, so the balances are today's and a missed webhook gets caught up within a day. Items that need repair aren't synced but keep their last known balance. Revoked Items are left out.
  - Then it upserts one row per account (hidden ones included) on (`account_id`, `snapshot_date`). The date is today in `settings.time_zone`, or America/New_York without a settings row, so a rerun replaces that day's row.
  - Scheduled on cron-job.org daily at 23:30 America/New_York, so a date's row is that day's closing balance. The Sunday rows feed the recap's net worth change.

**Gate B: Data trust gate**

- [x] For one full statement cycle per card: no missing or duplicate transactions compared with the statement
- [x] Known subscriptions show up as recurring streams
- [x] Deposits from my parents count as income, and moves between my own accounts don’t
- [x] “Owed on cards” matches each issuer’s current balance including pending charges, with nothing counted twice or missed
- [x] Liabilities due dates and statement balances match the issuers’ sites
- **Signed off Dec 18, 2026.** Owed on cards stays `current_balance` + pending for every issuer, so no per-account setting was needed. Alert pushes can be turned on (`ALERT_PUSHES=on` in Vercel Production). Recap pushes still wait for 4 generated recaps to be read in M4.

**M3: Features.** TDD for `lib/finance` (`isSpending`, safe to spend, radar flags, alert triggers), then the Home tab, the Recurring tab, and the 15-minute notifications cron job with quiet hours.
- **M3 status (Dec 18, 2026): built.**
  - `lib/finance`: classifier, cadence, safe to spend and runway, radar, pace, net worth and card status, alert triggers, similarity matcher.
  - The query boundary, plus the 15-minute notifications tick with quiet hours (alert pushes gated).
  - Tabs: Home, Recurring and Activity; Accounts' net worth and card state; Settings' money and alert controls.
  - **Moved to M4 polish:** the account sheet (rename, hide, See transactions, balance chart) and the Fidelity holdings sheet. Both are display-only additions to Accounts, and Settings already has the spending-cash toggles.
- **Activity added to M3 (Dec 18, 2026).** No milestone listed the Activity tab, but its overrides (`spending_override`, `income_override`, category) feed `isSpending` and `isIncome`, and Gate B's income check needs them. So it's built at the end of M3.
- *Decisions made while building `lib/finance` (Dec 18, 2026):*
  - **Own-transfer matching** pairs a `TRANSFER_IN` only with a `TRANSFER_OUT` or `LOAN_PAYMENTS` outflow of the same amount on another account within 3 days, each outflow used once. Matching any outflow would let a $300 purchase cancel a $300 deposit from my parents.
  - **Owed on cards** = `current_balance` + the card's pending rows. Gate B confirmed this matches every linked issuer, so it stays one rule.
  - **Committed bills** use the stream's last amount (so a price increase counts at once), falling back to the average. A weekly stream repeats for every week in the horizon. A charge Plaid predicted but hasn't seen yet counts as due today. Quiet streams are left out.
  - **Usual daily spending** averages the 56 days before today, not including today.
  - **Runway states:** short < $0, tight < 7 days, otherwise comfortable. The 7–13 day range the visual spec left open reads as comfortable.
  - **Radar totals** leave out quiet streams. Card payments and transfers aren't subscriptions; one shared `isBillStream` rule decides that for the radar and for committed bills.
  - **Alerts only look at recent activity:** a charge must have been stored in the last 72 hours and be dated in the last 7 days. Price increases use the radar's >3% rule, and the newest charge must be in the last 7 days. A possible duplicate needs the same merchant key and amount at most 1 day apart (Plaid gives dates, not times). The median rule for large charges needs at least 5 charges in that category over 8 weeks. Keys use the pending id a posted row replaced, so one charge alerts once.
  - **Runway strip notches aren't tap targets.** Thirty ticks on a phone are about 11 px each, far under the 44 px minimum. The strip names up to three bills under their days, tapping it opens the breakdown sheet, and Coming up lists every bill and card due date. Card due dates are notches too (money leaves that day), though they're already counted in "owed on cards".
  - **Home's status line** reports the oldest sync among working connections. A broken connection shows its own banner, and the number gets a "may be off" line.
  - **The E2E seed is the scenario moved to today.** Safe to spend doesn't change when the whole scenario moves in time (a property test checks this), so E2E asserts the same $1,014 on any date.
  - **Activity pages hold whole days.** A page is 50 rows rounded up to the end of the last day, and the cursor is that day. Each day header's spending total always covers every row of the day. Day totals and the summary use `isSpending`, with own-transfer matching fed by transfer rows within 3 days of the page.
  - **"Transfers: hidden" hides only real transfers.** Rows that are neither spending nor income and sit in a transfer or loan-payment category are hidden. Money from my parents arrives as `TRANSFER_IN` but counts as income, so it stays visible, and Activity shows its category as "Income".
  - **Row accessible names come from the visible text,** with screen-reader-only commas and an "in" for inflows ("DoorDash, Food and drink, Amex Gold 1004, 23.40, Pending"). The spec's suggested label put the amount first; an `aria-label` that reorders what's on screen fails WCAG 2.5.3 (label in name), which axe enforces in E2E. The same rule shaped Home's hero button. Long institution names are shortened in rows (American Express → Amex, Bank of America → BofA).
  - **The transaction sheet's Undo toast renders inside the sheet,** because a modal dialog makes the rest of the page inert. The list stays mounted when an edit filters its own row out, so the open sheet and its Undo survive (found by E2E).
  - **Similar merchants:** v1's Jaro-Winkler matcher is ported to work on `merchant_key`. A merchant is suggested when at least half its words match, or its Jaro-Winkler score is at least 0.85 (the plan's "DOORDASH*CHIPOTLE" and "DD DOORDASH" both qualify). Choosing "All DoorDash" writes `merchant_rules`, and its Undo puts back whatever rules were there before.
  - **Alert pushes stay off for real data until Gate B sign-off.** The notifications tick records alerts in the Home inbox. Pushing them (other than connection broken, live since M1) waits for a switch I turn on after Gate B.

**M4: Weekly recap and polish.**
- TDD in this order: `recap-facts`, `rankHighlights`, the template, the validator, eligibility. Then `llm.ts`, the prompt, the recap check in the notifications tick, and the card.
- AI categorization batches for low-confidence merchants.
- Data export and the offline dashboard snapshot.
- From M3: the account sheet (rename, hide, See transactions, balance chart once 30 days of snapshots exist) and the holdings sheet.
- Done when: 4 real past weeks have been generated and read, and the template and LLM versions agree on every number.
- **M4 status (Dec 19, 2026): built.**
  - The recap: merged and live (PR #5). Groq wrote the 4 past weeks (Nov 16 – Dec 7), every draft passed the validator, and I read them and signed off on Dec 19. `RECAP_PUSHES=on` is set in Production; the first pushed recap is Monday Dec 21's.
  - AI categorization, data export, the offline label, and the account and holdings sheets.
  - Needs `supabase db push` for migration 004 before it deploys.
- *Decisions made while building the rest of M4 (Dec 19, 2026):*
  - **The categorization queue is a SQL function** (`pending_ai_merchants`, service role only): low or unknown PFC confidence, no guess yet, no merchant rule of mine. Transfers, loan payments and person-to-person keys are never queued, in SQL and again in code, because their names can be people's.
  - **One batch of up to 50 merchants per tick, at most 40 calls a day,** counted from `ai_usage_events`. That leaves most of Groq's 100 a day for the recap and its retries. A few hundred backfilled merchants clear in a few hours.
  - **The answer is a strict JSON schema** (Groq's constrained decoding on gpt-oss): every merchant required, each one of the PFC primaries minus `INCOME`, `TRANSFER_*` and `LOAN_PAYMENTS`, so a guess can never change what counts as spending or income. Temperature 0. A failed or unreadable batch stores nothing and waits for the next tick.
  - **Every model call is logged** (`ai_usage_events`: kind, model, tokens, ok, error), the recap's included, through one wrapper.
  - **Export:** JSON is everything exportable as one file; CSV is the ledger only, which is what a spreadsheet wants (one CSV of every table mixes unrelated columns). `plaid_items` and push subscriptions are never exported; accounts carry their institution's name instead. CSV text cells that a spreadsheet would run as a formula get a leading `'`; amounts keep Plaid's sign, spelled out in the header.
  - **Offline uses the service worker's existing page cache, not IndexedDB.** Home is already cached network-first, so an offline launch shows the last Home. Home stamps its render time into the page, and the offline notice reads it from the cached copy: "Offline, as of 9:14 am." A second store would only duplicate what the cache holds.
  - **One account sheet, with holdings inside it for investment accounts,** instead of a separate holdings sheet: rename, hide and See transactions apply to a brokerage too. Hidden accounts sit under a "1 hidden account" disclosure, so they can be found and un-hidden.
  - **The balance history is a small SVG line, not Recharts:** one line with its low, high and date range. It needs no axes, and Recharts would be the biggest client dependency on the page.
  - **The weekly recap has its own push switch** in Settings, next to the alert types.
- *Decisions made while building the recap (Dec 18–19, 2026):*
  - **Comparisons use everyday spending.** Charges that belong to a recurring stream are left out of the baseline, `byCategory` and the "usual" comparison, as `usualDailySpendCents` already does. Otherwise rent lands in one week of four: that week reads as a huge "Rent and utilities" swing and the other three as quiet weeks. `spentCents` stays the true total, and `recurringCents` / `everydayCents` say how it splits, so the note can say "$158, $55 of it on bills and subscriptions".
  - **Coming up is the week after the recap's week** (Mon–Sun), whenever the recap is written, so a Wednesday recap looks at the same days as a Monday one. Card due dates are listed **without amounts**: a statement balance tied to a card is a balance, which the privacy rule keeps from the provider. The bill-cluster highlight counts bills only.
  - **"Quiet" means went quiet that week**, not every quiet stream every week. New streams and price changes are judged as of the week's end, so a past week's recap is the same whenever it's generated.
  - **Highlights rank by dollars moved**, after subscription changes, which always lead. Ties follow the table's order. An unusual charge replaces its own category's swing (one fact, said once). A merchant spike is looked for among the top 5 merchants.
  - **Subscription prices keep their cents** ("Spotify went from $11.99 to $12.99"); every other amount is whole dollars. The prompt says so, and the validator matches within $1 either way.
  - **The model sees dollars.** `factsForModel` turns every `…Cents` field into `…Usd`, so the model never does unit conversion. Stored facts stay in cents.
  - **The template is held to the validator's number rule** (a test renders every scenario week), so the two versions can't disagree on a number by construction.
  - **Notes are sentences** ("Usual amounts are based on 7 weeks so far.") so both versions can use them as they are.
  - **The recap runs after the tick answers** (`after()`): one model call can take longer than cron-job.org waits. Its `weekly_recap` alert is recorded then and pushed by the next tick, behind `RECAP_PUSHES=on`, separate from `ALERT_PUSHES`. Home's Needs attention leaves `weekly_recap` rows out; the card is the recap's place.
  - **Manual trigger:** `POST /api/cron/recap?week=…` never waits on eligibility (problems become notes), rewrites the week, keeps its regeneration count and never pushes. It answers with metadata only, so recap text never lands in a terminal or a log.
  - **Reading recaps back:** the card lists up to 4 earlier ready recaps, which is how the 4 real past weeks get read before `RECAP_PUSHES` goes on.
  - **Regenerate** goes through the service role (recaps are read-only to the user) and is refused past 3 per week or for a recap that isn't ready.
  - **`ai_usage_events` waits for AI categorization.** The recap is one call a week; categorization is what needs a daily budget against Groq's 100 requests a day.
  - **`LLM_FALLBACK_MODEL`** is an env var rather than a hard-coded `gpt-oss-20b`, so a provider switch stays an env change.

**After MVP: v1 history import.** A one-time script reads v1’s local `transactions.db`, maps each v1 card to a v2 account, and imports only rows dated before that account’s earliest Plaid transaction, as `source = 'csv_v1'`. v1’s categories map to PFC primaries. Rows that overlap Plaid’s range are dropped, which avoids duplicates without any matching logic.
- **Done (Dec 19, 2026):** 112 rows imported, Jul 5 – Dec 23, 2024, all onto the Chase credit card. `npm run import:v1` is a dry run; `-- --write` imports and replaces any earlier v1 import, so it can be rerun.
- *What the plan got wrong, and what changed:*
  - **v1 never recorded a card.** Its `transactions` table has no card or account column, so "map each v1 card to a v2 account" was impossible as written, and I didn't want to map cards by hand. The script infers the account instead. v1 rows inside Plaid's range are matched to Plaid rows: same amount, a date within 3 days, a similar merchant (the M3 matcher), each Plaid row used once. That shows which account v1 was tracking, merchant by merchant. Older rows go to their merchant's matched account, else to the clear majority account (at least 10 matches and 60%); a row that can't be placed is skipped, never guessed. Against real data: 176 of 415 overlapping v1 rows matched, 90% of them on the Chase card.
  - **Transfers are left out** (190 rows). v1 stored every amount as positive, so a transfer has no direction, and guessing would make balances and income wrong. Transfers never count as spending anyway.
  - **Purchases become money out and income money in**, in Plaid's sign. Foreign-currency rows use v1's stored USD amount. Dates before 2010 are dropped (one row was dated 2001, a v1 parsing error).
  - **Categories:** Dining, Groceries and Gas keep their PFC detailed category for the later reward mapping, and get `pfc_confidence` MEDIUM. v1's "Other" comes in uncategorized with UNKNOWN confidence, so AI categorization picks it up.
  - **How it ran:** locally, against production, with the service-role key taken from the logged-in Supabase CLI inside the one command, never printed or written down. `vercel env pull` was not used: it would bring the Production Plaid keys onto the machine. The report prints counts, date ranges and account names only.

**M5: Daily-use polish (started Dec 19, 2026).** The MVP works on real data. The biggest gaps now are in the screens I use every day, not missing features, so M5 comes before anything from Later ideas. It was found by reading the built UI against how I actually reach the app, which is mostly through a push.
- **Alerts lead somewhere.** Every alert used to open `/home`, and Needs attention offered only Dismiss, so I couldn't act on what an alert was about. Each alert type gets a destination where I can act:
  - large charge → that transaction's sheet (`/activity?tx=…`);
  - possible duplicate → Activity filtered to that merchant over the two days, so both charges sit side by side;
  - statement due and high utilization → that card's account sheet (`/accounts?account=…`);
  - price increase → its row on Recurring;
  - connection broken → Accounts.
  
  The destination is worked out from the alert's type and payload, both for the push and for the inbox row, so alerts recorded before M5 get links too. A Needs attention row opens its destination; Dismiss stays separate.

  *Built (Dec 19, 2026):*
  - `alertHref(type, payload)` in `lib/notifications/alert-links.ts` is the one rule. `findAlerts` sets each alert's `url` from it. The notifications tick works it out again when it pushes a held alert, rather than reading the stored `url`. Home's inbox uses it for each row's link and leaves a row unlinked when the answer would be Home itself.
  - **`?tx=` takes the alert's key, not a database id.** Alerts key a charge by its Plaid id, or by the pending id it replaced once it posts. Activity matches the key against `plaid_transaction_id` or `pending_transaction_id`, so a link from a pending-charge push still opens the posted charge. The key is limited to letters, digits, `-` and `_` because it goes into a PostgREST `or` filter. If the charge is gone, Activity says so instead of opening an empty sheet.
  - **The sheet gets its kind on the server.** A deep-linked charge may not be on the first page, so its spending/income kind is classified with the same transfer context the list uses.
  - **Possible-duplicate payloads now carry `merchantKey`, `from` and `to`.** One recorded before M5 has only the two ids, so its link opens the later charge.
  - **Closing a deep-linked sheet drops the param** (`?tx=`, `?account=`), so Back and reload don't open it again.
  - Recurring rows have `id="stream-…"` and are marked while targeted.
- **Loading and error states.** Every tab is rendered on the server per request and had no `loading.tsx` or `error.tsx`. On a phone, switching tabs showed nothing while the queries ran, and a failed query showed Next's default error page. Add ledger-styled skeletons for each tab and an error boundary with Try again.

  *Built (Dec 19, 2026):*
  - **A `loading.tsx` for each tab:** the real title at once, then static placeholders in `tick-empty` shaped like that page. Home's placeholder is an empty runway strip. They don't pulse (Motion: nothing animates by itself), and they appear only after 180 ms, so a fast load never flashes them. Screen readers get "Loading Activity…" and `aria-busy`.
  - **One `error.tsx` for every tab:** it sits inside the tabs layout, so the tab bar and the other tabs keep working. It shows the tab's title, "Couldn't load Recurring", Try again (Next 16's `retry`, which refetches) and the server's digest as "Reference …" to search the function log for. It never shows the error message, which can carry data. Offline, it says so and retries by itself when the connection returns. The wording is a pure, tested `tabErrorView`.
  - **A `global-error.tsx`** for the root layout, on the same paper.
  - **E2E:** a held tab request shows the skeleton. For the error state, the test revokes read access to `recurring_streams` inside the local Supabase container and restores it in a `finally`, so the boundary is tested against a real server failure. A failed RSC request alone doesn't reach the boundary; Next falls back to a full page load. These tests block the service worker, because once it controls the page, fetches go through it and `page.route` never sees them.
- **Sync from Home.** Sync now lived only on Accounts. Make Home's “Synced 12 min ago” line the control.

  *Built (Dec 19, 2026):*
  - **The status line is the button:** “Synced 12 min ago · Sync now”, then “Syncing…” while it runs. Its accessible name is its visible text. It shows under the connection banners too. A second line appears only with news; “Synced just now” would repeat the line itself.
  - **One `useSyncNow` hook** backs both Home's line and Accounts' Sync now. The route now returns each Item's institution name, so the message names a bank.
  - **`syncOutcomeMessage` stops claiming success when a bank failed.** The old button said “Synced just now” even when an Item came back `error` or `timeout`. In order:
    - a broken connection: “Amex needs reconnecting.”;
    - a failure: “Bank of America didn’t sync. It’ll try again on its own.”;
    - new rows: “Synced. 3 new transactions.”;
    - a refresh request: “Synced. Asked your banks for anything newer.”, because Plaid's answer arrives later by webhook;
    - otherwise “Synced just now.” A `deferred` run, already held by another trigger, counts as fine.
  - **The strip refills after a sync** (Motion), because the runway strip is keyed on Home's `status.syncedAt`. The E2E test marks a tick, fakes the sync route (E2E never calls Plaid) and moves the seeded sync time forward. Removing the key makes it fail.
- **Show when a bank's access is about to expire.** `plaid_items.consent_expires_at` is saved from `PENDING_EXPIRATION` but nothing showed it. Show “Chase access ends Mar 3 · Renew” on Home's status line and on Accounts before it lapses, not after it breaks.

  *Built (Dec 19, 2026):*
  - **The webhook was the wrong source.** Plaid's docs (SDK v52, checked Dec 19) say `PENDING_EXPIRATION` fires only for institutions in Europe; US Items get `PENDING_DISCONNECT`, which carries no date. So for my banks the column would never have been filled. The Item itself carries `consent_expiration_time`: null where consent doesn't expire, which per Plaid is most US institutions, with a small number that do. `/accounts/get`, which every sync already calls, returns the Item. The sync port now passes it through, and `markSynced` stores it every sync, with null clearing it, because the Item's value is authoritative and a renewal moves it. `CONSENT_UPDATED` also stores its date, without marking anything broken.
  - **I don't know yet whether any of my four banks expires consent.** If none does, this never shows. Checking `plaid_items.consent_expires_at` after the first production sync on this version will tell.
  - **The banner shows from 14 days out**, on Home and Accounts, for a working connection only: a broken one already has “needs reconnecting”. It reads “Chase access ends Monday. Renew it to keep syncing.” (or “ended Dec 10.” if the date has passed and nothing has broken yet), with **Renew**. Renew is the same update mode as Reconnect: no slot. Its sync then stores Plaid's new date.
  - **One push a week out:** a new alert type, `consent_expiring`, keyed by Item and expiry date, so a renewal with a new date can warn again. It follows quiet hours and has its own switch in Settings (migration `005_consent_expiring.sql`, **needs `supabase db push` before deploy**). Like the recap, it stays out of Needs attention, because the banner is its place.
  - **Banners rank by urgency on both tabs:** broken, then access ending, then loading history, then new accounts. Before, they followed link order, which put a warning above a broken connection.
  - The rules are a pure `lib/finance/consent.ts`, tested on the New York calendar (an expiry at 03:00 UTC is still “today” the evening before). Storing the date is covered against local Postgres, and the switch by pgTAP.
- **Small fixes:** remember the recap's Hide state; Activity loads more on scroll as specced (the button stays as the fallback); the M1-era comment on the Accounts page; Settings' Gate B wording now that alert pushes are on.
- **Not UX:**
  - **Missed jobs alert.** Snapshot, recap and categorization failures only reach the Vercel function log. The daily snapshot is the only source of balance history, so a missed day is gone for good. A missed snapshot (no row for yesterday) becomes a Needs attention row.

    *Built (Dec 19, 2026):*
    - **The check:** each 15-minute notifications tick reads the newest `balance_snapshots` date on or before yesterday. If that's older than yesterday, the job stopped, and a `snapshot_missed` alert is recorded. It shows in Needs attention, links to Accounts and pushes, with its own switch (migration `006_snapshot_missed.sql`, **needs `supabase db push` before deploy**).
    - **One alert per outage,** keyed by the first missed day. The first morning it reads “Last night's balance snapshot didn't run”; a longer outage doesn't repeat it, and the inbox row stays until dismissed. The body says where to look (cron-job.org and the Vercel function log). Nothing in the app can fill a missed day in.
    - **From 01:00 local:** the job runs at 23:30, so an hour's grace keeps a late run from alerting.
    - **No alert if no snapshot was ever written:** nothing has stopped, as with a new setup or a seed without snapshots.
    - The rule is a pure `snapshotMissedAlert` in `lib/finance/snapshots.ts`, with the tick tested against local Postgres both ways. Recap and categorization failures still only reach the log. The recap already retries every tick and says on Home when it's incomplete; categorization only delays a better category.
  - **Backups.** Check what the Supabase free plan actually keeps. If it isn't enough, schedule the existing JSON export to storage I own.
  - **Decide the Preview question** below (keep Preview locked, as recommended).
- **Use it for a week alongside M5.** The first pushed recap is Monday Dec 21. Note what feels wrong on real data and add it here before choosing what follows.
- **After M5:** ~~dark mode, then the net worth timeline~~ Spending came first (below), then dark mode (Visual design), both built Dec 25, 2026.

**M6: Spending (built Dec 25, 2026).** Vault computed category totals for the recap but nothing let me browse them. The spec is under UI and navigation → Spending.
- **Migration `007_spending.sql` needs `supabase db push` before deploy:** every tab’s query reads the view’s two new columns.
- **Found on the way:** the net worth change counted one account twice when the snapshot 30 days back was also the first one ever, which would have shown for a day around Jan 17. Fixed, with a regression test.
- **An old duplicate alert** recorded before this links by posted dates, so it can miss a charge that posted later than it was made. New ones use `spent_on`.

**M7: Refund tracker (built Dec 25, 2026).** Mark a charge as “refund expected” in its sheet, and get one nudge if nothing arrives.
- **Only the date is stored** (`transactions.refund_expected_by`). Whether the money came is worked out from the transactions (`lib/finance/refunds`), so there’s no status to keep in step.
- **Only a sure match settles it:** the same merchant and the same amount, on or after the charge. One credit settles one charge, the oldest first.
- **Anything less is a question.** A different amount from that merchant (part of an order, or another order), or the same amount under another name, shows as “$20.00 came from Amazon Dec 14. Was that it?” A small Amazon credit must not quietly close a $300 return.
- **The nudge** (`refund_overdue`) fires the day after the date, once per charge and date, with its own push switch. It clears itself when the refund arrives, when I stop waiting, or when I give it longer. The tick clears before it delivers, so a nudge held overnight isn’t pushed after the money came.
- **Spending totals don’t change.** The charge counts until the refund lands, and then nets off as refunds always have.
- **Migration `008_refunds.sql` needs `supabase db push` before deploy.** It also replaces `apply_transactions_sync`, so a pending charge’s refund date carries over when it posts.

## Open questions and later ideas

**Open questions**

- [x] Which institutions, in what order? Chase, Amex, BofA, Fidelity (must-haves). See Institutions and slot plan.
- [x] `days_requested` maximum: 730 (default 90).
- [x] Cost: everything runs on free tiers, $0 a month. See Free-tier budget.
- [x] AI provider: Groq free tier with Zero Data Retention, behind a provider-agnostic `llm.ts`, with a templated fallback. Gemini’s free tier is rejected because it trains on prompts. Revisit for Ask Vault, which is chattier.
- [x] Before M4, read Groq’s services agreement (no-training clause) and Data Controls page directly. Done Dec 18, 2026; see AI provider.
- [x] Bootstrap: copy from axis at a fixed commit, no shared package. Same GitHub repo, with v1 kept on a branch and its tags.
- [x] Supabase: a separate project from axis.
- [x] Categories: PFC as the only list; reward categories come later as a mapping.
- [x] v1 history: import after MVP, only rows older than Plaid’s range. Done Dec 19, 2026 (accounts inferred; see After MVP).
- [x] Plaid team: none yet. A new team should be on the Trial plan. Confirm this in M0.
- [x] Fidelity cash management account: none, so Fidelity is investments only.
- [x] Name: keep “Vault.”
- [x] Visual direction: Security paper (light). Dark mode from the steel palette, done Dec 25, 2026.
- [x] Tab label: “Recurring” (fits under its icon). Route `/recurring`.
- [x] Trial products: the 8-product bundle includes Recurring, Liabilities and Investments.
- [x] When an Item counts: at the `public_token` exchange. Check for duplicates before exchanging.
- [x] Slots 5–7: held for Robinhood, Capital One and Citi, linked only if I open accounts there. Discover cards belong on the Capital One Item.
- [x] I pay every card in full, so safe to spend subtracts each card’s full current balance.
- [x] Income is irregular (parents + odd sources), so safe to spend has no payday. It shows runway at my usual pace, with an optional next income date.
- [ ] Preview deployments and Supabase (found while deploying M0, decide before M1): there is one Supabase project, so a Preview deploy with Plaid Sandbox keys would write Sandbox Items into the same `plaid_items` table the slot guard counts, and mix fake data with real. For now Preview has no `ALLOWED_USER_ID` (it fails closed) and gets no Plaid keys. Options: keep Preview locked and develop against local Supabase (free, recommended), or a second free Supabase project for Preview (uses the free tier's second slot).
- [x] Does Fidelity work on Trial? It can’t be requested there. **Yes:** it linked on Dec 18, 2026 in M2, with `investments` only.
- [x] Does Mona Sans have `tnum`? Yes, with a small width drift; Martian Grotesk has none, so Mona Sans stays (Typography).

**Later ideas (v2.1 and beyond)**

| Idea | Notes |
| --- | --- |
| Ask Vault | Chat where the model answers through read-only SQL tools over `v_transactions`; axis’s Coach is the template |
| Spending map | Leaflet map from `transactions.location`; reuse axis’s `LeafletMap` |
| Fidelity view | Allocation, contributions vs growth, dividend calendar |
| No-spend streaks | Calendar heatmap; reuse axis’s `CalendarStreak` |
| Splits / IOUs | Mark a charge as shared and match the incoming Venmo payment |
| Card optimizer | Per-card reward rules; flag purchases where another card earns more |
| Vault Wrapped | Year-end story-style recap |
| Axis crossover | Cost per gym session or race fees through axis’s API tokens |
