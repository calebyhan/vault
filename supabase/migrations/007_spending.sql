-- Spending tab. Two columns on v_transactions, so every tab puts a charge in the same month and the
-- same category:
--   spent_on        the day I bought it (authorized), or the day it posted when the bank gives no other
--   spending_group  effective_category, with groceries apart from other food and drink, and
--                   UNCATEGORIZED for none. Only spending totals use it; rules and overrides still
--                   pick from the PFC primaries.
-- New columns go last: create or replace can't reorder a view's columns.
create or replace view v_transactions with (security_invoker = true) as
select
  t.*,
  e.category as effective_category,
  case
    when t.category_override is not null then 'override'
    when r.category is not null then 'rule'
    when t.pfc_confidence in ('LOW', 'UNKNOWN') and ai.category is not null then 'ai'
    else 'bank'
  end as category_source,
  coalesce(t.authorized_date, t.date) as spent_on,
  case
    when e.category is null then 'UNCATEGORIZED'
    when e.category <> 'FOOD_AND_DRINK' then e.category
    when t.pfc_detailed = 'FOOD_AND_DRINK_GROCERIES' then 'GROCERIES'
    else 'RESTAURANTS'
  end as spending_group
from transactions t
left join merchant_rules r on r.user_id = t.user_id and r.merchant_key = t.merchant_key
left join merchant_ai_categories ai on ai.merchant_key = t.merchant_key
cross join lateral (
  select coalesce(
    t.category_override,
    r.category,
    case when t.pfc_confidence in ('LOW', 'UNKNOWN') then ai.category end,
    t.pfc_primary
  ) as category
) e;

create index transactions_user_spent_on_idx on transactions (user_id, (coalesce(authorized_date, date)) desc, id);
