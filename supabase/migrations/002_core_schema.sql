-- Core schema (plan: "Supabase schema"). Mirrors Plaid's model, items → accounts → transactions,
-- plus vault's own layers. Every user table has RLS (user_id = auth.uid()) and explicit grants;
-- anon gets nothing. Writes of bank data happen only through the service role.
--
-- Additions to the plan's sketch (recorded in the plan):
--   plaid_items.new_accounts_available  NEW_ACCOUNTS_AVAILABLE webhook → "Add account" banner
--   transactions.merchant_key            normalized in TypeScript at sync time; joins rules, AI guesses, aliases

-- New objects in public grant nothing to anon by default (Supabase's defaults grant everything).
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke all on functions from anon, public;

-- Plaid connections: one row per Item = one Trial slot. Rows are never deleted, so count(*) = slots used.
create table plaid_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plaid_item_id text unique not null,
  institution_id text not null,
  institution_name text not null,
  access_token_enc bytea not null,              -- AES-256-GCM (lib/crypto); never sent to the client
  products text[] not null,
  transactions_cursor text,
  status text not null default 'ok' check (status in ('ok', 'needs_repair', 'revoked')),
  error_code text,
  consent_expires_at timestamptz,
  initial_update_complete boolean not null default false,
  historical_update_complete boolean not null default false,
  new_accounts_available boolean not null default false,
  sync_lock_until timestamptz,                  -- lease: only one syncItem per Item at a time
  sync_requested boolean not null default false,
  refresh_requested_at timestamptz,             -- "Sync now" cooldown for /transactions/refresh
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, institution_id)              -- duplicate-institution guard, enforced by the database
);

create table accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references plaid_items on delete cascade,
  plaid_account_id text unique not null,
  name text,
  official_name text,
  mask text,
  display_name text,
  type text,
  subtype text,
  current_balance numeric,
  available_balance numeric,
  credit_limit numeric,
  iso_currency_code text default 'USD',
  hidden boolean not null default false,
  is_spending_cash boolean not null default false,
  updated_at timestamptz
);
create index accounts_item_idx on accounts (item_id);

create table transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid not null references accounts on delete cascade,
  plaid_transaction_id text unique,             -- null for csv_v1 rows
  pending_transaction_id text,
  pending boolean not null,
  date date not null,
  authorized_date date,
  amount numeric not null,                      -- Plaid sign: positive = money out
  merchant_name text,
  name text,
  merchant_key text,
  pfc_primary text,
  pfc_detailed text,
  pfc_confidence text,
  category_override text,
  note text,
  income_override boolean,
  spending_override boolean,
  location jsonb,
  source text not null default 'plaid' check (source in ('plaid', 'csv_v1')),
  created_at timestamptz not null default now()
);
create index transactions_user_date_idx on transactions (user_id, date desc, id);
create index transactions_account_date_idx on transactions (account_id, date desc);
create index transactions_pending_id_idx on transactions (pending_transaction_id) where pending_transaction_id is not null;
create index transactions_merchant_key_idx on transactions (user_id, merchant_key);

-- Plaid has no balance history, so a daily cron job builds it (M2).
create table balance_snapshots (
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid not null references accounts on delete cascade,
  snapshot_date date not null,
  current_balance numeric,
  available_balance numeric,
  primary key (account_id, snapshot_date)
);

create table liabilities (
  account_id uuid primary key references accounts on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  last_statement_balance numeric,
  last_statement_issue_date date,
  minimum_payment_amount numeric,
  next_payment_due_date date,
  last_payment_amount numeric,
  last_payment_date date,
  is_overdue boolean,
  aprs jsonb,
  updated_at timestamptz
);

create table recurring_streams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plaid_stream_id text unique not null,
  account_id uuid references accounts on delete cascade,
  direction text not null check (direction in ('inflow', 'outflow')),
  merchant_name text,
  description text,
  frequency text,
  average_amount numeric,
  last_amount numeric,
  last_date date,
  predicted_next_date date,
  status text,
  is_active boolean,
  pfc_primary text,
  plaid_transaction_ids text[],
  user_status text check (user_status in ('keep', 'review')),
  updated_at timestamptz
);

-- Shared reference data: no user_id.
create table securities (
  plaid_security_id text primary key,
  ticker text,
  name text,
  type text,
  close_price numeric,
  close_price_as_of date
);

create table holdings (
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid not null references accounts on delete cascade,
  plaid_security_id text not null references securities,
  quantity numeric,
  cost_basis numeric,
  institution_value numeric,
  primary key (account_id, plaid_security_id)
);

create table merchant_rules (
  user_id uuid not null references auth.users (id) on delete cascade,
  merchant_key text not null,
  category text not null,
  primary key (user_id, merchant_key)
);

-- Every alert is a row; push is one way of delivering it.
create table alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null,
  dedupe_key text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  pushed_at timestamptz,
  dismissed_at timestamptz,
  unique (user_id, type, dedupe_key)
);

create table ai_recaps (
  user_id uuid not null references auth.users (id) on delete cascade,
  week_start date not null,
  status text not null check (status in ('ready', 'incomplete')),
  body text not null,
  source text not null check (source in ('llm', 'template')),
  model text,
  prompt_version int,
  facts jsonb not null,
  regenerations int not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, week_start)
);

create table counterparty_aliases (
  user_id uuid not null references auth.users (id) on delete cascade,
  merchant_key text not null,
  alias text not null,
  primary key (user_id, merchant_key)
);

-- One AI category guess per merchant, shared reference data.
create table merchant_ai_categories (
  merchant_key text primary key,
  category text not null,
  model text,
  created_at timestamptz not null default now()
);

create table settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  safe_to_spend_buffer numeric not null default 200,
  next_income_date date,
  bills_horizon_days int not null default 30,
  large_charge_amount numeric not null default 250,
  large_charge_median_multiple numeric not null default 3,
  utilization_alert_pct numeric not null default 30,
  quiet_hours_start time not null default '22:00',
  quiet_hours_end time not null default '08:00',
  time_zone text not null default 'America/New_York'
);

-- Effective category: my override → my merchant rule → AI guess (LOW/UNKNOWN confidence only) → Plaid PFC.
create view v_transactions with (security_invoker = true) as
select
  t.*,
  coalesce(
    t.category_override,
    r.category,
    case when t.pfc_confidence in ('LOW', 'UNKNOWN') then ai.category end,
    t.pfc_primary
  ) as effective_category,
  case
    when t.category_override is not null then 'override'
    when r.category is not null then 'rule'
    when t.pfc_confidence in ('LOW', 'UNKNOWN') and ai.category is not null then 'ai'
    else 'bank'
  end as category_source
from transactions t
left join merchant_rules r on r.user_id = t.user_id and r.merchant_key = t.merchant_key
left join merchant_ai_categories ai on ai.merchant_key = t.merchant_key;

-- RLS: every user table is scoped to its owner. Grants below decide which commands are allowed.
do $$
declare t text;
begin
  foreach t in array array['plaid_items', 'accounts', 'transactions', 'balance_snapshots', 'liabilities',
    'recurring_streams', 'holdings', 'merchant_rules', 'alerts', 'ai_recaps', 'counterparty_aliases', 'settings']
  loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy %I on %I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      'owner_only_' || t, t);
  end loop;
end $$;

alter table securities enable row level security;
alter table merchant_ai_categories enable row level security;
create policy read_securities on securities for select to authenticated using (true);
create policy read_merchant_ai_categories on merchant_ai_categories for select to authenticated using (true);

-- Grants. Start from nothing, then allow only what the app needs.
revoke all on table plaid_items, accounts, transactions, balance_snapshots, liabilities, recurring_streams, securities,
  holdings, merchant_rules, alerts, ai_recaps, counterparty_aliases, merchant_ai_categories, settings, v_transactions
  from anon, authenticated;

grant select, insert, update, delete on table plaid_items, accounts, transactions, balance_snapshots, liabilities,
  recurring_streams, securities, holdings, merchant_rules, alerts, ai_recaps, counterparty_aliases,
  merchant_ai_categories, settings to service_role;
grant select on table v_transactions to service_role;

-- plaid_items: the token, cursor and lease are service-role only, even for reads.
grant select (id, user_id, institution_id, institution_name, products, status, error_code, consent_expires_at,
  initial_update_complete, historical_update_complete, new_accounts_available, refresh_requested_at,
  last_synced_at, created_at) on table plaid_items to authenticated;

-- Bank data is read-only to the user; only my own edit columns are writable.
grant select on table accounts, transactions, v_transactions, balance_snapshots, liabilities, recurring_streams,
  securities, holdings, alerts, ai_recaps, merchant_ai_categories to authenticated;
grant update (display_name, hidden, is_spending_cash) on table accounts to authenticated;
grant update (category_override, note, income_override, spending_override) on table transactions to authenticated;
grant update (user_status) on table recurring_streams to authenticated;
grant update (dismissed_at) on table alerts to authenticated;
grant select, insert, update, delete on table merchant_rules, counterparty_aliases to authenticated;
grant select, insert, update on table settings to authenticated;
