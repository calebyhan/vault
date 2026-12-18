-- Layer 2: RLS, grants, the slot guard and v_transactions for the core schema.
-- Synthetic users, institutions and amounts only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

insert into auth.users (id, email) values
  ('bbbbbbbb-0001-4000-8000-000000000001', 'me@example.test'),
  ('bbbbbbbb-0002-4000-8000-000000000002', 'else@example.test');

-- Seed as the service role (owner of all writes).
insert into plaid_items (id, user_id, plaid_item_id, institution_id, institution_name, access_token_enc, products, status)
values
  ('bbbbbbbb-1000-4000-8000-000000000001', 'bbbbbbbb-0001-4000-8000-000000000001', 'item-a', 'ins_test_a', 'Test Bank A',
   '\x00ff'::bytea, '{transactions}', 'ok'),
  ('bbbbbbbb-1000-4000-8000-000000000002', 'bbbbbbbb-0001-4000-8000-000000000001', 'item-b', 'ins_test_b', 'Test Bank B',
   '\x00ff'::bytea, '{transactions}', 'revoked'),
  ('bbbbbbbb-1000-4000-8000-000000000003', 'bbbbbbbb-0002-4000-8000-000000000002', 'item-c', 'ins_test_a', 'Test Bank A',
   '\x00ff'::bytea, '{transactions}', 'ok');

insert into accounts (id, user_id, item_id, plaid_account_id, name, type, subtype) values
  ('bbbbbbbb-2000-4000-8000-000000000001', 'bbbbbbbb-0001-4000-8000-000000000001', 'bbbbbbbb-1000-4000-8000-000000000001',
   'acct-a-checking', 'Checking', 'depository', 'checking'),
  ('bbbbbbbb-2000-4000-8000-000000000003', 'bbbbbbbb-0002-4000-8000-000000000002', 'bbbbbbbb-1000-4000-8000-000000000003',
   'acct-c-checking', 'Checking', 'depository', 'checking');

insert into transactions (user_id, account_id, plaid_transaction_id, pending, date, amount, merchant_name, name, merchant_key,
                          pfc_primary, pfc_confidence, category_override) values
  ('bbbbbbbb-0001-4000-8000-000000000001', 'bbbbbbbb-2000-4000-8000-000000000001', 'tx-override', false, '2026-12-01', 12.50,
   'Corner Cafe', 'CORNER CAFE 123', 'corner cafe', 'FOOD_AND_DRINK', 'VERY_HIGH', 'ENTERTAINMENT'),
  ('bbbbbbbb-0001-4000-8000-000000000001', 'bbbbbbbb-2000-4000-8000-000000000001', 'tx-rule', false, '2026-12-02', 40.00,
   'Fuel Stop', 'FUEL STOP 9', 'fuel stop', 'TRANSPORTATION', 'HIGH', null),
  ('bbbbbbbb-0001-4000-8000-000000000001', 'bbbbbbbb-2000-4000-8000-000000000001', 'tx-ai-low', false, '2026-12-03', 9.99,
   'Mystery Shop', 'MYSTERY SHOP', 'mystery shop', 'GENERAL_MERCHANDISE', 'LOW', null),
  ('bbbbbbbb-0001-4000-8000-000000000001', 'bbbbbbbb-2000-4000-8000-000000000001', 'tx-ai-high', false, '2026-12-04', 5.00,
   'Mystery Shop', 'MYSTERY SHOP', 'mystery shop', 'GENERAL_MERCHANDISE', 'HIGH', null),
  ('bbbbbbbb-0001-4000-8000-000000000001', 'bbbbbbbb-2000-4000-8000-000000000001', 'tx-plain', false, '2026-12-05', 3.00,
   'Gum', 'GUM', 'gum', 'FOOD_AND_DRINK', 'VERY_HIGH', null),
  ('bbbbbbbb-0002-4000-8000-000000000002', 'bbbbbbbb-2000-4000-8000-000000000003', 'tx-else', false, '2026-12-05', 99.00,
   'Elsewhere', 'ELSEWHERE', 'elsewhere', 'FOOD_AND_DRINK', 'VERY_HIGH', null);

insert into merchant_rules (user_id, merchant_key, category) values
  ('bbbbbbbb-0001-4000-8000-000000000001', 'fuel stop', 'TRAVEL'),
  ('bbbbbbbb-0001-4000-8000-000000000001', 'corner cafe', 'GENERAL_SERVICES');
insert into merchant_ai_categories (merchant_key, category, model) values ('mystery shop', 'PERSONAL_CARE', 'test-model');

-- 1–2: every public table has RLS; anon has no table privileges anywhere.
select ok((select bool_and(rowsecurity) from pg_tables where schemaname = 'public'), 'RLS is enabled on every public table');
select is(
  (select count(*)::int from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'),
  0, 'anon has no privileges on any public table or view');

-- 3–4: slot guard.
select throws_ok(
  $$insert into plaid_items (user_id, plaid_item_id, institution_id, institution_name, access_token_enc, products)
    values ('bbbbbbbb-0001-4000-8000-000000000001', 'item-dup', 'ins_test_a', 'Test Bank A', '\x00'::bytea, '{transactions}')$$,
  '23505', null, 'a second Item at the same institution is refused by the database');
select is((select count(*)::int from plaid_items where user_id = 'bbbbbbbb-0001-4000-8000-000000000001'), 2,
  'the slot count includes revoked Items');

-- 5–9: v_transactions effective category precedence.
select is((select effective_category from v_transactions where plaid_transaction_id = 'tx-override'), 'ENTERTAINMENT',
  'my override beats a merchant rule and PFC');
select is((select effective_category from v_transactions where plaid_transaction_id = 'tx-rule'), 'TRAVEL',
  'a merchant rule beats PFC');
select is((select effective_category from v_transactions where plaid_transaction_id = 'tx-ai-low'), 'PERSONAL_CARE',
  'the AI guess is used for LOW confidence');
select is((select effective_category from v_transactions where plaid_transaction_id = 'tx-ai-high'), 'GENERAL_MERCHANDISE',
  'the AI guess is ignored for HIGH confidence');
select is((select category_source from v_transactions where plaid_transaction_id = 'tx-plain'), 'bank',
  'category_source says where the category came from');

-- As me.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0001-4000-8000-000000000001","role":"authenticated"}', true);

select is((select count(*)::int from plaid_items), 2, 'I see my two Items');
select throws_ok('select access_token_enc from plaid_items', '42501', null,
  'authenticated can never read access_token_enc');
select throws_ok('select transactions_cursor from plaid_items', '42501', null,
  'authenticated can never read the sync cursor');
select lives_ok('select id, institution_name, status, error_code, last_synced_at from plaid_items',
  'authenticated can read the non-secret Item columns');
select throws_ok($$update plaid_items set status = 'ok'$$, '42501', null, 'authenticated cannot change Items');
select is((select count(*)::int from accounts), 1, 'I see only my accounts');
select is((select count(*)::int from transactions), 5, 'I see only my transactions');
select is((select count(*)::int from v_transactions), 5, 'v_transactions honors RLS (security_invoker)');

select lives_ok($$update transactions set note = 'lunch', category_override = 'FOOD_AND_DRINK' where plaid_transaction_id = 'tx-plain'$$,
  'I can edit a note and a category');
select throws_ok($$update transactions set amount = 0 where plaid_transaction_id = 'tx-plain'$$, '42501', null,
  'I cannot edit bank data such as the amount');
select lives_ok($$update accounts set display_name = 'Main', is_spending_cash = true, hidden = false$$,
  'I can rename an account and mark it as spending cash');
select throws_ok($$update accounts set current_balance = 1$$, '42501', null, 'I cannot edit balances');
select lives_ok($$insert into merchant_rules (user_id, merchant_key, category) values
  ('bbbbbbbb-0001-4000-8000-000000000001', 'gum', 'FOOD_AND_DRINK')$$, 'I can add a merchant rule');
select throws_ok($$insert into merchant_rules (user_id, merchant_key, category) values
  ('bbbbbbbb-0002-4000-8000-000000000002', 'gum', 'FOOD_AND_DRINK')$$, '42501', null,
  'I cannot add a rule for someone else');
select lives_ok($$insert into settings (user_id) values ('bbbbbbbb-0001-4000-8000-000000000001')$$,
  'I can create my settings row');
select is((select count(*)::int from merchant_ai_categories), 1, 'AI categories are readable reference data');
select throws_ok($$insert into merchant_ai_categories (merchant_key, category) values ('x', 'y')$$, '42501', null,
  'authenticated cannot write AI categories');

-- As someone else.
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0002-4000-8000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from transactions where plaid_transaction_id like 'tx-%' and plaid_transaction_id <> 'tx-else'), 0,
  'another user sees none of my transactions');
select is((select count(*)::int from plaid_items where user_id = 'bbbbbbbb-0001-4000-8000-000000000001'), 0,
  'another user sees none of my Items');

-- As anon.
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok('select count(*) from transactions', '42501', null, 'anon cannot read transactions');

select * from finish();
rollback;
