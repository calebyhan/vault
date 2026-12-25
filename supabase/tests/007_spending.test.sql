-- v_transactions' spending columns: the day I bought it, and groceries apart from other food.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email) values
  ('aaaaaaaa-0071-4000-8000-000000000071', 'spending@example.test'),
  ('aaaaaaaa-0072-4000-8000-000000000072', 'spending-other@example.test');
insert into plaid_items (id, user_id, plaid_item_id, institution_id, institution_name, access_token_enc, products) values
  ('bbbbbbbb-0071-4000-8000-000000000071', 'aaaaaaaa-0071-4000-8000-000000000071', 'spending-item', 'ins_spending', 'Test Bank', '\x00', '{transactions}');
insert into accounts (id, user_id, item_id, plaid_account_id, type) values
  ('cccccccc-0071-4000-8000-000000000071', 'aaaaaaaa-0071-4000-8000-000000000071', 'bbbbbbbb-0071-4000-8000-000000000071', 'spending-account', 'credit');
insert into transactions (user_id, account_id, plaid_transaction_id, pending, date, authorized_date, amount, pfc_primary, pfc_detailed, category_override)
select 'aaaaaaaa-0071-4000-8000-000000000071', 'cccccccc-0071-4000-8000-000000000071', v.id, false, v.posted::date, v.authorized::date, 1, v.prim, v.detail, v.override
from (values
  ('sp-late',      '2026-12-02', '2026-11-30', 'TRAVEL', null, null),
  ('sp-no-auth',   '2026-12-02', null, null, null, null),
  ('sp-grocery',   '2026-12-02', null, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES', null),
  ('sp-coffee',    '2026-12-02', null, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_COFFEE', null),
  ('sp-moved-out', '2026-12-02', null, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES', 'MEDICAL'),
  ('sp-moved-in',  '2026-12-02', null, 'TRAVEL', 'TRAVEL_FLIGHTS', 'FOOD_AND_DRINK')
) as v(id, posted, authorized, prim, detail, override);

select is((select spent_on from v_transactions where plaid_transaction_id = 'sp-late'), '2026-11-30'::date, 'a charge belongs to the day it was authorized');
select is((select spent_on from v_transactions where plaid_transaction_id = 'sp-no-auth'), '2026-12-02'::date, 'or the day it posted, when the bank gives no other');
select is((select spending_group from v_transactions where plaid_transaction_id = 'sp-no-auth'), 'UNCATEGORIZED', 'no category is a group of its own');
select is((select spending_group from v_transactions where plaid_transaction_id = 'sp-grocery'), 'GROCERIES', 'groceries are apart from other food');
select is((select spending_group from v_transactions where plaid_transaction_id = 'sp-coffee'), 'RESTAURANTS', 'other food and drink is together');
select is((select spending_group from v_transactions where plaid_transaction_id = 'sp-moved-out'), 'MEDICAL', 'my category wins over the bank''s detail');
select is((select spending_group from v_transactions where plaid_transaction_id = 'sp-moved-in'), 'RESTAURANTS', 'a charge I moved into food without a grocery detail is other food');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0072-4000-8000-000000000072","role":"authenticated"}', true);
select is((select count(*)::int from v_transactions), 0, 'the view still honors RLS');

select * from finish();
rollback;
