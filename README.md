# Vault

A single-user personal finance PWA: every account synced through Plaid, one "am I OK?" number on the home tab, timely pushes and a weekly recap. Built on the same stack as [axis](https://github.com/calebyhan/axis): Next.js App Router on Vercel, Supabase (Postgres, Auth, RLS), Web Push and cron-job.org.

Vault v1, the Electron desktop app fed by CSV imports, lives on the [`v1` branch](https://github.com/calebyhan/vault/tree/v1) and at tag `v1.0.2`; its release downloads stay attached to their tags.

- The plan, and the source of truth for how v2 works: [docs/Vault v2 plan.md](docs/Vault%20v2%20plan.md)
- Files ported from axis and at which commit: [docs/axis-port.md](docs/axis-port.md)

## Rules this repo keeps

- **Public repo, no real money data.** Fixtures, seeds and recorded Plaid responses are synthetic or from Plaid Sandbox. No `.env*` file is ever committed. CI fails on a real-looking 16-digit number or a Production Plaid token under the fixture folders.
- **$0 to run.** Free tiers only. The Plaid Trial plan is never upgraded, and no Production application is ever submitted.
- **Production Plaid keys exist only in Vercel's Production environment.** `PLAID_ENV=production` throws anywhere `VERCEL_ENV` isn't `production`.
- **Money is integer cents** inside `lib/finance` and `lib/ai`.

## Local development

Requires Node 24+, Docker and the Supabase CLI.

```sh
npm install
supabase start                 # local Postgres + Auth in Docker; applies supabase/migrations
npm run dev
```

Put local values in `.env.local` (git-ignored). `supabase status -o env` prints the local Supabase URL and keys.

If `supabase start` fails after `supabase link`, the link step pinned the hosted project's service versions under `supabase/.temp/` (`*-version` files); move those aside and start again.

`npm run import:v1` (dry run) or `npm run import:v1 -- --write` imports v1's history (plan: After MVP). It reads v1's database read-only from its Electron data folder (or `--db <path>`), and `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `ALLOWED_USER_ID` from the environment. It prints counts only.

`npm run record:sandbox` reads `PLAID_CLIENT_ID` and `PLAID_SANDBOX_SECRET` from `.env.local`. It is pinned to Plaid Sandbox and never reads `PLAID_SECRET`.

### Environment variables

| Added in | Variable | Notes |
| --- | --- | --- |
| M0 | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | Vault's own Supabase project, never axis's |
| M0 | `NEXT_PUBLIC_APP_URL` | e.g. `https://<project>.vercel.app`. Required: the Plaid webhook URL is built from it, and Next.js inlines it at build time, so changing it needs a redeploy |
| M0 | `ALLOWED_USER_ID` | The one Supabase user allowed in. Unset in production = nobody gets past `/login` (fail closed) |
| M0 | `NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT` | VAPID keys: `npx web-push generate-vapid-keys`. Subject is a `mailto:` |
| M0 | `CRON_SECRET` | cron-job.org sends `Authorization: Bearer <CRON_SECRET>` |
| M1 | `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV=sandbox` | Sandbox everywhere except Vercel Production |
| M1 | `TOKEN_ENCRYPTION_KEY` | 32 random bytes, base64: `openssl rand -base64 32` |
| M2 | Production `PLAID_SECRET`, `PLAID_ENV=production` | Vercel **Production** scope only |
| M3 | `ALERT_PUSHES=on` | Set in Production since Gate B (Dec 18, 2026). Off: alerts appear in Home's inbox but aren't pushed (connection alerts always push) |
| M4 | `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | Groq (`https://api.groq.com/openai/v1`, `openai/gpt-oss-120b`), OpenAI-compatible, Zero Data Retention on. Production only. Unset = the recap uses its template |
| M4 | `LLM_FALLBACK_MODEL` | Optional; tried once after a 429 (`openai/gpt-oss-20b`: Groq's limits are per model) |
| M4 | `RECAP_PUSHES=on` | Set in Production since the 4 recaps were read (Dec 19, 2026). Off: the recap is written and shown on Home but not pushed |

### Scheduled jobs

`GET|POST /api/cron/<job>` with `Authorization: Bearer $CRON_SECRET`:

| Job | Schedule | From |
| --- | --- | --- |
| `notifications` | every 15 minutes | Records alerts (M3) and delivers them outside quiet hours, held ones up to a day later; keeps Supabase awake. Then, after answering, writes last week's recap once it's due (from 08:00 Monday local; its push goes out with the next tick) and categorizes one batch of up to 50 unsure merchants (at most 40 calls a day) |
| `snapshot` | daily, 23:30 America/New_York | M2: answers 202 at once, then syncs every healthy Item and writes one `balance_snapshots` row per account (results in the Vercel function log) |
| `recap` | manual only | `POST /api/cron/recap?week=YYYY-MM-DD` (a Monday): writes or rewrites that week's recap and pushes nothing. Answers with status and source only, never the text; read it on Home under Earlier recaps |

## Testing

| Layer | Command | Runs in CI |
| --- | --- | --- |
| Unit (Vitest) | `npm test`, `npm run test:coverage` | every push (`ci.yml`) |
| Database (pgTAP on local Supabase) | `supabase test db` | every push (`ci.yml`) |
| Sync engine against local Supabase | `npm run test:int` (after exporting `supabase status -o env`, below) | every push (`ci.yml`) |
| Client bundle check | `npm run build && npm run check:bundle` | every push (`ci.yml`) |
| Live Plaid Sandbox | `npm run record:sandbox` (`-- --write` saves fixtures) | nightly (`sandbox-live.yml`), never required |
| Live Link flow (Gate A) | `npm run build` with the E2E env (see above), then `npm run e2e:live`: real Plaid Link in Chromium, link → duplicate refused → `reset_login` → Reconnect in update mode | by hand; needs the Sandbox keys in `.env.local` |
| Real Plaid webhooks | `ngrok http 8787`, then `WEBHOOK_TUNNEL_URL=https://… npm run record:webhook` (saves fixtures when all verify) | by hand, when the webhook format may have changed |
| Fixture leak check | `npm run check:fixtures` | every push (`ci.yml`) |
| End-to-end + axe (Playwright) | see below | pull requests to `main` (`e2e.yml`) |

End-to-end tests run against a production build backed by local Supabase, with two local-only email/password users (Google OAuth can't be automated; the production project never enables passwords):

```sh
supabase start
eval "$(supabase status -o env | sed 's/^/export SUPABASE_/')"
NEXT_PUBLIC_SUPABASE_URL=$SUPABASE_API_URL \
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$SUPABASE_PUBLISHABLE_KEY \
NEXT_PUBLIC_APP_URL=http://localhost:3100 npm run build
npx playwright install chromium   # once
npm run test:e2e
```

## License

MIT. Mona Sans is © The Mona Sans Project Authors, SIL Open Font License 1.1 (`src/app/fonts/MonaSans-OFL.txt`).
