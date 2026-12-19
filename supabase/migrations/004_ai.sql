-- M4: AI categorization's queue and the AI usage log (plan: Categories; Free-tier budget).

-- Every model call, so the tick can keep categorization inside Groq's free tier (100 requests a
-- day per model). Shared, not per user, like merchant_ai_categories. Service role only.
create table ai_usage_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('recap', 'categorize')),
  model text,
  prompt_tokens int,
  completion_tokens int,
  ok boolean not null,
  error text
);
create index ai_usage_events_created_idx on ai_usage_events (created_at desc);
alter table ai_usage_events enable row level security;
revoke all on table ai_usage_events from anon, authenticated;
grant select, insert on table ai_usage_events to service_role;

-- Merchants still waiting for an AI guess: low or unknown PFC confidence, no guess yet, no rule of
-- mine deciding it anyway. Busiest first, with the bank's most common category as a hint.
-- Transfers and person-to-person payments are never queued: their names can be people's, and
-- only merchant names may leave the app.
create function pending_ai_merchants(p_limit int)
returns table (merchant_key text, bank_category text, transactions bigint)
language sql
stable
set search_path = public
as $$
  select t.merchant_key, mode() within group (order by t.pfc_primary), count(*)
  from transactions t
  where t.pfc_confidence in ('LOW', 'UNKNOWN')
    and t.merchant_key is not null
    and coalesce(t.pfc_primary, '') not in ('TRANSFER_IN', 'TRANSFER_OUT', 'LOAN_PAYMENTS')
    and t.merchant_key !~* '(zelle|venmo|cash ?app|paypal)'
    and not exists (select 1 from merchant_ai_categories a where a.merchant_key = t.merchant_key)
    and not exists (select 1 from merchant_rules r where r.user_id = t.user_id and r.merchant_key = t.merchant_key)
  group by t.merchant_key
  order by count(*) desc, t.merchant_key
  limit p_limit;
$$;
revoke execute on function pending_ai_merchants(int) from public, anon, authenticated;
grant execute on function pending_ai_merchants(int) to service_role;
