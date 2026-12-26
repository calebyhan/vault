-- Refund tracking: the date I expect money back is mine to set, survives a charge posting, and has a push switch.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email) values
  ('aaaaaaaa-0081-4000-8000-000000000081', 'refund@example.test'),
  ('aaaaaaaa-0082-4000-8000-000000000082', 'refund-other@example.test');
insert into notification_preferences (user_id, enabled) values ('aaaaaaaa-0081-4000-8000-000000000081', true);
insert into plaid_items (id, user_id, plaid_item_id, institution_id, institution_name, access_token_enc, products) values
  ('bbbbbbbb-0081-4000-8000-000000000081', 'aaaaaaaa-0081-4000-8000-000000000081', 'refund-item', 'ins_refund', 'Test Bank', '\x00', '{transactions}');
insert into accounts (id, user_id, item_id, plaid_account_id, type) values
  ('cccccccc-0081-4000-8000-000000000081', 'aaaaaaaa-0081-4000-8000-000000000081', 'bbbbbbbb-0081-4000-8000-000000000081', 'refund-account', 'credit');
insert into transactions (user_id, account_id, plaid_transaction_id, pending, date, amount) values
  ('aaaaaaaa-0081-4000-8000-000000000081', 'cccccccc-0081-4000-8000-000000000081', 'rf-pending', true, '2026-12-01', 40);

select is((select refund_overdue_enabled from notification_preferences where user_id = 'aaaaaaaa-0081-4000-8000-000000000081'),
  true, 'the switch starts on, like every alert type');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0081-4000-8000-000000000081","role":"authenticated"}', true);
update transactions set refund_expected_by = '2026-12-15' where plaid_transaction_id = 'rf-pending';
select is((select refund_expected_by from v_transactions where plaid_transaction_id = 'rf-pending'), '2026-12-15'::date, 'I can set it, and the view shows it');
select throws_ok($$update transactions set amount = 0 where plaid_transaction_id = 'rf-pending'$$, '42501', null, 'bank data is still read-only');

select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0082-4000-8000-000000000082","role":"authenticated"}', true);
select is((select count(*)::int from v_transactions), 0, 'the view still honors RLS');
reset role;

-- The charge posts: a new row replaces the pending one.
select is((apply_transactions_sync('bbbbbbbb-0081-4000-8000-000000000081', null, 'c1',
  '[{"plaid_transaction_id":"rf-posted","plaid_account_id":"refund-account","pending_transaction_id":"rf-pending","pending":false,"date":"2026-12-03","amount":40}]',
  '[]', '["rf-pending"]') ->> 'applied'), 'true', 'the posted charge applies');
select is((select refund_expected_by from transactions where plaid_transaction_id = 'rf-posted'), '2026-12-15'::date, 'and keeps the date I set while it was pending');

-- A later correction from the bank leaves my edit alone.
select apply_transactions_sync('bbbbbbbb-0081-4000-8000-000000000081', 'c1', 'c2', '[]',
  '[{"plaid_transaction_id":"rf-posted","plaid_account_id":"refund-account","pending":false,"date":"2026-12-03","amount":41}]', '[]');
select is((select refund_expected_by from transactions where plaid_transaction_id = 'rf-posted'), '2026-12-15'::date, 'a modified row keeps it too');
select ok(not has_function_privilege('authenticated', 'apply_transactions_sync(uuid, text, text, jsonb, jsonb, jsonb)', 'execute'),
  'replacing the sync function didn''t open it up');

select * from finish();
rollback;
