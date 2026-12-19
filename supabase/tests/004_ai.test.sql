-- Layer 2: the AI categorization queue and the usage log. Synthetic rows only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email) values ('dddddddd-0001-4000-8000-000000000001', 'me@example.test');
insert into plaid_items (id, user_id, plaid_item_id, institution_id, institution_name, access_token_enc, products) values
  ('dddddddd-1000-4000-8000-000000000001', 'dddddddd-0001-4000-8000-000000000001', 'item-1', 'ins_1', 'Bank One', '\x00'::bytea, '{transactions}');
insert into accounts (id, user_id, item_id, plaid_account_id, name, type, subtype) values
  ('dddddddd-2000-4000-8000-000000000001', 'dddddddd-0001-4000-8000-000000000001', 'dddddddd-1000-4000-8000-000000000001', 'acct-1', 'Card', 'credit', 'credit card');

insert into transactions (user_id, account_id, plaid_transaction_id, pending, date, amount, name, merchant_key, pfc_primary, pfc_confidence)
select 'dddddddd-0001-4000-8000-000000000001', 'dddddddd-2000-4000-8000-000000000001', 'tx-' || n, false, '2026-12-01', 10, upper(k), k, p, c
from (values
  (1, 'corner bodega', 'GENERAL_MERCHANDISE', 'LOW'),
  (2, 'corner bodega', 'FOOD_AND_DRINK', 'LOW'),
  (3, 'corner bodega', 'GENERAL_MERCHANDISE', 'UNKNOWN'),
  (4, 'tiny print shop', 'GENERAL_SERVICES', 'LOW'),
  (5, 'big grocer', 'FOOD_AND_DRINK', 'VERY_HIGH'),
  (6, 'online transfer to a person', 'TRANSFER_OUT', 'LOW'),
  (7, 'zelle to a person', 'GENERAL_SERVICES', 'LOW'),
  (8, 'venmo a person', null, 'UNKNOWN'),
  (9, 'already guessed', 'GENERAL_MERCHANDISE', 'LOW'),
  (10, 'my rule shop', 'GENERAL_MERCHANDISE', 'LOW')
) as v(n, k, p, c);
insert into merchant_ai_categories (merchant_key, category, model) values ('already guessed', 'ENTERTAINMENT', 'test');
insert into merchant_rules (user_id, merchant_key, category) values ('dddddddd-0001-4000-8000-000000000001', 'my rule shop', 'TRAVEL');

-- 1–2: only low-confidence merchants with no guess and no rule, most transactions first; never
-- transfers or person-to-person payments (their names can be people's).
select results_eq(
  'select merchant_key, bank_category, transactions from pending_ai_merchants(10)',
  $$values ('corner bodega'::text, 'GENERAL_MERCHANDISE'::text, 3::bigint), ('tiny print shop', 'GENERAL_SERVICES', 1)$$,
  'the queue holds low-confidence merchants without a guess or a rule, busiest first, with their usual bank category');
select results_eq('select count(*) from pending_ai_merchants(1)', $$values (1::bigint)$$, 'the queue honors its limit');

-- 3: the usage log starts empty and takes inserts from the service role.
insert into ai_usage_events (kind, model, prompt_tokens, completion_tokens, ok) values ('categorize', 'm', 10, 5, true);
select results_eq('select count(*) from ai_usage_events', $$values (1::bigint)$$, 'service role writes usage');
select throws_ok($$insert into ai_usage_events (kind, ok) values ('chat', true)$$, '23514', null, 'usage kinds are checked');

-- 5–8: neither the user nor anon can read usage or run the queue.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"dddddddd-0001-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok('select count(*) from ai_usage_events', '42501', null, 'authenticated cannot read ai_usage_events');
select throws_ok('select * from pending_ai_merchants(10)', '42501', null, 'authenticated cannot run the queue');
reset role;
set local role anon;
select throws_ok('select count(*) from ai_usage_events', '42501', null, 'anon cannot read ai_usage_events');
select throws_ok('select * from pending_ai_merchants(10)', '42501', null, 'anon cannot run the queue');
reset role;

select * from finish();
rollback;
