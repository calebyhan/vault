-- Refund tracker: the day I expect money back for a charge by. Whether it came is worked out from the
-- transactions (lib/finance/refunds), so this is the only thing stored.
alter table transactions add column refund_expected_by date;
grant update (refund_expected_by) on table transactions to authenticated;

-- Its push switch, on by default like every alert type.
alter table notification_preferences
  add column refund_overdue_enabled boolean not null default true;

-- As 007, plus the new column. The table's columns are listed: t.* would now put the new one in the
-- middle, and create or replace can only add at the end.
create or replace view v_transactions with (security_invoker = true) as
select
  t.id, t.user_id, t.account_id, t.plaid_transaction_id, t.pending_transaction_id, t.pending, t.date, t.authorized_date, t.amount, t.merchant_name, t.name,
  t.merchant_key, t.pfc_primary, t.pfc_detailed, t.pfc_confidence, t.category_override, t.note, t.income_override, t.spending_override, t.location, t.source, t.created_at,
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
  end as spending_group,
  t.refund_expected_by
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

-- As 003, except that a posted charge also keeps the refund date I set while it was pending.
create or replace function apply_transactions_sync(
  p_item_id uuid,
  p_expected_cursor text,
  p_next_cursor text,
  p_added jsonb,
  p_modified jsonb,
  p_removed jsonb
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_cursor text;
  v_user uuid;
  v_rows jsonb := coalesce(p_added, '[]'::jsonb) || coalesce(p_modified, '[]'::jsonb);
  v_expected int;
  v_written int;
  v_removed int;
begin
  select transactions_cursor, user_id into v_cursor, v_user
    from plaid_items where id = p_item_id for update;
  if not found then
    raise exception 'apply_transactions_sync: unknown item %', p_item_id;
  end if;
  if v_cursor is distinct from p_expected_cursor then
    return jsonb_build_object('applied', false, 'reason', 'cursor_moved');
  end if;

  select count(distinct value ->> 'plaid_transaction_id') into v_expected from jsonb_array_elements(v_rows);

  with incoming as (
    select distinct on (x.plaid_transaction_id) x.*, a.id as account_uuid
      from jsonb_array_elements(v_rows) with ordinality as e(value, ord)
      cross join lateral jsonb_to_record(e.value) as x(
             plaid_transaction_id text, plaid_account_id text, pending_transaction_id text, pending boolean,
             date date, authorized_date date, amount numeric, merchant_name text, name text, merchant_key text,
             pfc_primary text, pfc_detailed text, pfc_confidence text, location jsonb)
      join accounts a on a.plaid_account_id = x.plaid_account_id and a.item_id = p_item_id
     order by x.plaid_transaction_id, e.ord desc
  ),
  written as (
    insert into transactions (
      user_id, account_id, plaid_transaction_id, pending_transaction_id, pending, date, authorized_date, amount,
      merchant_name, name, merchant_key, pfc_primary, pfc_detailed, pfc_confidence, location,
      category_override, note, income_override, spending_override, refund_expected_by)
    select v_user, i.account_uuid, i.plaid_transaction_id, i.pending_transaction_id, coalesce(i.pending, false), i.date,
           i.authorized_date, i.amount, i.merchant_name, i.name, i.merchant_key, i.pfc_primary, i.pfc_detailed,
           i.pfc_confidence, i.location,
           p.category_override, p.note, p.income_override, p.spending_override, p.refund_expected_by
      from incoming i
      left join transactions p
        on i.pending_transaction_id is not null and p.plaid_transaction_id = i.pending_transaction_id
    on conflict (plaid_transaction_id) do update set
      account_id = excluded.account_id,
      pending_transaction_id = excluded.pending_transaction_id,
      pending = excluded.pending,
      date = excluded.date,
      authorized_date = excluded.authorized_date,
      amount = excluded.amount,
      merchant_name = excluded.merchant_name,
      name = excluded.name,
      merchant_key = excluded.merchant_key,
      pfc_primary = excluded.pfc_primary,
      pfc_detailed = excluded.pfc_detailed,
      pfc_confidence = excluded.pfc_confidence,
      location = excluded.location
      -- my edit columns are deliberately left alone on update
    returning 1
  )
  select count(*) into v_written from written;

  if v_written <> v_expected then
    raise exception 'apply_transactions_sync: % row(s) reference accounts not on item %', v_expected - v_written, p_item_id;
  end if;

  delete from transactions t
   using accounts a
   where t.account_id = a.id
     and a.item_id = p_item_id
     and t.plaid_transaction_id in (select jsonb_array_elements_text(coalesce(p_removed, '[]'::jsonb)));
  get diagnostics v_removed = row_count;

  update plaid_items set transactions_cursor = p_next_cursor where id = p_item_id;

  return jsonb_build_object('applied', true, 'written', v_written, 'removed', v_removed);
end;
$$;
