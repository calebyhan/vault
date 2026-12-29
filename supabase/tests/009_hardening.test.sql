-- Layer 2: the categorization queue never offers a name behind a person-to-person payment, and the
-- shared tables only show a user what their own rows point at. Synthetic rows only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values
  ('99999999-0001-4000-8000-000000000001', 'me@example.test'),
  ('99999999-0002-4000-8000-000000000002', 'else@example.test');
insert into plaid_items (id, user_id, plaid_item_id, institution_id, institution_name, access_token_enc, products) values
  ('99999999-1000-4000-8000-000000000001', '99999999-0001-4000-8000-000000000001', 'item-9', 'ins_9', 'Bank Nine', '\x00'::bytea, '{transactions}');
insert into accounts (id, user_id, item_id, plaid_account_id, name, type) values
  ('99999999-2000-4000-8000-000000000001', '99999999-0001-4000-8000-000000000001', '99999999-1000-4000-8000-000000000001', 'acct-9', 'Card', 'credit');

-- merchant_key drops "PAYPAL *", so only the bank's text says who these are.
insert into transactions (user_id, account_id, plaid_transaction_id, pending, date, amount, name, merchant_key, pfc_primary, pfc_confidence)
select '99999999-0001-4000-8000-000000000001', '99999999-2000-4000-8000-000000000001', 'tx9-' || n, false, '2026-12-01', 10, raw, k, 'GENERAL_SERVICES', c
from (values
  (1, 'PAYPAL *JOHN DOE', 'nine john doe', 'LOW'),
  (2, 'PP*JANE ROE', 'nine jane roe', 'LOW'),
  (3, 'APPLE CASH SAM POE', 'nine apple cash sam poe', 'LOW'),
  (4, 'WIRE TO ALEX LOE', 'nine wire to alex loe', 'UNKNOWN'),
  (5, 'KIM MOE', 'nine kim moe', 'LOW'),
  (6, 'PAYPAL *KIM MOE', 'nine kim moe', 'HIGH'),
  (7, 'WIRELESS SHOP', 'nine wireless shop', 'LOW')
) as v(n, raw, k, c);
insert into merchant_ai_categories (merchant_key, category) values ('nine guessed shop', 'TRAVEL'), ('nine unrelated', 'TRAVEL');
insert into transactions (user_id, account_id, plaid_transaction_id, pending, date, amount, name, merchant_key) values
  ('99999999-0001-4000-8000-000000000001', '99999999-2000-4000-8000-000000000001', 'tx9-8', false, '2026-12-01', 10, 'GUESSED SHOP', 'nine guessed shop');
insert into securities (plaid_security_id, ticker) values ('sec-nine', 'NINE');
insert into holdings (user_id, account_id, plaid_security_id, quantity) values
  ('99999999-0001-4000-8000-000000000001', '99999999-2000-4000-8000-000000000001', 'sec-nine', 1);

select results_eq(
  $$select merchant_key from pending_ai_merchants(1000) where merchant_key like 'nine %'$$, $$values ('nine wireless shop'::text)$$,
  'a key is never queued when any of its charges was a person-to-person payment');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"99999999-0001-4000-8000-000000000001","role":"authenticated"}', true);
select results_eq($$select ticker from securities where plaid_security_id = 'sec-nine'$$, $$values ('NINE'::text)$$, 'I can read a security I hold');
select results_eq($$select merchant_key from merchant_ai_categories where merchant_key like 'nine %'$$, $$values ('nine guessed shop'::text)$$,
  'I can read AI categories for merchants I have charges from, and no others');
select set_config('request.jwt.claims', '{"sub":"99999999-0002-4000-8000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from securities), 0, 'someone else learns nothing about what I hold');
select is((select count(*)::int from merchant_ai_categories), 0, 'someone else learns nothing about where I shop');
reset role;
set local role service_role;
select is((select count(*)::int from merchant_ai_categories where merchant_key like 'nine %'), 2, 'the jobs still see everything');
reset role;

select * from finish();
rollback;
