-- Layer 2: apply_transactions_sync and the per-Item sync lease (Gate A items 2, 4 and 5 at the database level).
-- Synthetic Sandbox-shaped rows only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

insert into auth.users (id, email) values ('cccccccc-0001-4000-8000-000000000001', 'me@example.test');
insert into plaid_items (id, user_id, plaid_item_id, institution_id, institution_name, access_token_enc, products) values
  ('cccccccc-1000-4000-8000-000000000001', 'cccccccc-0001-4000-8000-000000000001', 'item-1', 'ins_1', 'Bank One', '\x00'::bytea, '{transactions}'),
  ('cccccccc-1000-4000-8000-000000000002', 'cccccccc-0001-4000-8000-000000000001', 'item-2', 'ins_2', 'Bank Two', '\x00'::bytea, '{transactions}');
insert into accounts (id, user_id, item_id, plaid_account_id, name, type, subtype) values
  ('cccccccc-2000-4000-8000-000000000001', 'cccccccc-0001-4000-8000-000000000001', 'cccccccc-1000-4000-8000-000000000001', 'acct-1', 'Card', 'credit', 'credit card'),
  ('cccccccc-2000-4000-8000-000000000002', 'cccccccc-0001-4000-8000-000000000001', 'cccccccc-1000-4000-8000-000000000002', 'acct-2', 'Checking', 'depository', 'checking');
-- A row on the other Item, to prove removals stay scoped to their Item.
insert into transactions (user_id, account_id, plaid_transaction_id, pending, date, amount, name)
values ('cccccccc-0001-4000-8000-000000000001', 'cccccccc-2000-4000-8000-000000000002', 'tx-other-item', false, '2026-12-01', 1, 'OTHER');

create temporary table batch1 as select
  jsonb_build_array(
    jsonb_build_object('plaid_transaction_id', 'tx-a', 'plaid_account_id', 'acct-1', 'pending', false, 'date', '2026-12-01',
      'amount', 12.99, 'name', 'STREAMING CO', 'merchant_name', 'Streaming Co', 'merchant_key', 'streaming co',
      'pfc_primary', 'ENTERTAINMENT', 'pfc_detailed', 'ENTERTAINMENT_TV_AND_MOVIES', 'pfc_confidence', 'VERY_HIGH'),
    jsonb_build_object('plaid_transaction_id', 'tx-pend', 'plaid_account_id', 'acct-1', 'pending', true, 'date', '2026-12-02',
      'amount', 23.40, 'name', 'FOOD DELIVERY', 'merchant_name', 'Food Delivery', 'merchant_key', 'food delivery',
      'pfc_primary', 'FOOD_AND_DRINK', 'pfc_confidence', 'HIGH'),
    jsonb_build_object('plaid_transaction_id', 'tx-c', 'plaid_account_id', 'acct-1', 'pending', false, 'date', '2026-12-03',
      'authorized_date', '2026-12-02', 'amount', -5.00, 'name', 'REFUND', 'merchant_key', 'refund', 'pfc_primary', 'GENERAL_MERCHANDISE')
  ) as added;

-- 1–4: a first sync from no cursor.
select is(
  (select (apply_transactions_sync('cccccccc-1000-4000-8000-000000000001', null, 'cursor-1', (select added from batch1), '[]', '[]'))->>'applied'),
  'true', 'a first batch applies from a null cursor');
select is((select transactions_cursor from plaid_items where id = 'cccccccc-1000-4000-8000-000000000001'), 'cursor-1',
  'and saves next_cursor with it');
select is((select count(*)::int from transactions where account_id = 'cccccccc-2000-4000-8000-000000000001'), 3, 'three rows added');
select is((select amount from transactions where plaid_transaction_id = 'tx-a'), 12.99::numeric, 'amounts keep exact cents');

-- 5–7: re-applying the same batch changes nothing.
select is(
  (select (apply_transactions_sync('cccccccc-1000-4000-8000-000000000001', null, 'cursor-1', (select added from batch1), '[]', '[]'))->>'applied'),
  'false', 'the same batch again (stale expected cursor) is not applied');
select is((select count(*)::int from transactions where account_id = 'cccccccc-2000-4000-8000-000000000001'), 3, 'no duplicate rows');
select is((select transactions_cursor from plaid_items where id = 'cccccccc-1000-4000-8000-000000000001'), 'cursor-1', 'cursor unchanged');

-- My edits on the pending charge.
update transactions set category_override = 'ENTERTAINMENT', note = 'split with roommate', spending_override = false,
  income_override = null where plaid_transaction_id = 'tx-pend';

-- 8–13: pending → posted keeps my edits, and modified rows keep them too.
select is(
  (select (apply_transactions_sync('cccccccc-1000-4000-8000-000000000001', 'cursor-1', 'cursor-2',
    jsonb_build_array(jsonb_build_object('plaid_transaction_id', 'tx-posted', 'plaid_account_id', 'acct-1',
      'pending_transaction_id', 'tx-pend', 'pending', false, 'date', '2026-12-03', 'amount', 25.40, 'name', 'FOOD DELIVERY',
      'merchant_key', 'food delivery', 'pfc_primary', 'FOOD_AND_DRINK')),
    jsonb_build_array(jsonb_build_object('plaid_transaction_id', 'tx-a', 'plaid_account_id', 'acct-1', 'pending', false,
      'date', '2026-12-01', 'amount', 13.99, 'name', 'STREAMING CO', 'merchant_key', 'streaming co', 'pfc_primary', 'ENTERTAINMENT')),
    '["tx-pend"]'))->>'applied'),
  'true', 'a batch with added, modified and removed applies');
select is((select count(*)::int from transactions where plaid_transaction_id = 'tx-pend'), 0, 'the pending row is removed');
select is((select category_override from transactions where plaid_transaction_id = 'tx-posted'), 'ENTERTAINMENT',
  'the posted row keeps my category');
select is((select note from transactions where plaid_transaction_id = 'tx-posted'), 'split with roommate', 'and my note');
select is((select spending_override from transactions where plaid_transaction_id = 'tx-posted'), false, 'and my "not spending" mark');
select is((select amount from transactions where plaid_transaction_id = 'tx-a'), 13.99::numeric, 'modified rows take the new amount');

-- 14–16: a failure halfway leaves the old cursor and rows.
select throws_ok(
  $$select apply_transactions_sync('cccccccc-1000-4000-8000-000000000001', 'cursor-2', 'cursor-3',
    jsonb_build_array(
      jsonb_build_object('plaid_transaction_id', 'tx-new-ok', 'plaid_account_id', 'acct-1', 'pending', false, 'date', '2026-12-04', 'amount', 1, 'name', 'OK'),
      jsonb_build_object('plaid_transaction_id', 'tx-new-bad', 'plaid_account_id', 'acct-unknown', 'pending', false, 'date', '2026-12-04', 'amount', 1, 'name', 'BAD')),
    '[]', '["tx-a"]')$$,
  'P0001', null, 'a row for an unknown account aborts the whole batch');
select is((select transactions_cursor from plaid_items where id = 'cccccccc-1000-4000-8000-000000000001'), 'cursor-2', 'old cursor kept');
select is((select count(*)::int from transactions where plaid_transaction_id in ('tx-new-ok', 'tx-a')), 1,
  'no partial insert, and the removal in the failed batch did not happen');

-- 17: removals are scoped to the Item being synced.
select apply_transactions_sync('cccccccc-1000-4000-8000-000000000001', 'cursor-2', 'cursor-3', '[]', '[]', '["tx-other-item"]');
select is((select count(*)::int from transactions where plaid_transaction_id = 'tx-other-item'), 1,
  'a removed id belonging to another Item is ignored');

-- 18–23: the lease.
select is(acquire_sync_lease('cccccccc-1000-4000-8000-000000000001', 300), true, 'the first trigger takes the lease');
select is(acquire_sync_lease('cccccccc-1000-4000-8000-000000000001', 300), false, 'a second trigger does not');
select is(acquire_sync_lease('cccccccc-1000-4000-8000-000000000001', 300), false, 'nor a third');
select is((select sync_requested from plaid_items where id = 'cccccccc-1000-4000-8000-000000000001'), true,
  'the losers leave a follow-up request');
select is(release_sync_lease('cccccccc-1000-4000-8000-000000000001'), true, 'release reports exactly one follow-up run');
select is(release_sync_lease('cccccccc-1000-4000-8000-000000000001'), false, 'and only one');

-- 24: an expired lease can be taken over.
update plaid_items set sync_lock_until = now() - interval '1 second' where id = 'cccccccc-1000-4000-8000-000000000001';
select is(acquire_sync_lease('cccccccc-1000-4000-8000-000000000001', 300), true, 'an expired lease is taken over');

-- 25: only the service role may call the sync functions.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0001-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select apply_transactions_sync('cccccccc-1000-4000-8000-000000000001', 'cursor-3', 'x', '[]', '[]', '[]')$$,
  '42501', null, 'authenticated cannot call apply_transactions_sync');

select * from finish();
rollback;
