-- Sync engine database functions (plan: "syncItem steps" 1, 4 and 7).
-- supabase-js can't run multi-statement transactions, so each of these is one transaction.
-- Service role only.

-- Step 1: take the Item's lease. Concurrent callers serialize on the row lock; under READ COMMITTED
-- the second re-checks the WHERE clause after the first commits, so exactly one wins.
-- A caller that loses leaves sync_requested = true so the winner runs once more.
create function acquire_sync_lease(p_item_id uuid, p_lease_seconds int default 300)
returns boolean
language plpgsql
set search_path = public
as $$
begin
  update plaid_items
     set sync_lock_until = now() + make_interval(secs => p_lease_seconds),
         sync_requested = false
   where id = p_item_id
     and (sync_lock_until is null or sync_lock_until <= now());
  if found then
    return true;
  end if;

  update plaid_items set sync_requested = true where id = p_item_id;
  return false;
end;
$$;

-- Step 7: release the lease. Returns true when another trigger arrived meanwhile,
-- meaning the caller should run exactly once more.
create function release_sync_lease(p_item_id uuid)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_requested boolean;
begin
  select sync_requested into v_requested from plaid_items where id = p_item_id for update;
  update plaid_items set sync_lock_until = null, sync_requested = false where id = p_item_id;
  return coalesce(v_requested, false);
end;
$$;

-- Step 4: apply one collected /transactions/sync result and save its cursor, atomically.
--   * Optimistic check: only applies if the stored cursor still equals p_expected_cursor, so a
--     batch can never be applied twice (e.g. after a lease expired mid-run).
--   * Added and modified rows are upserted; within the batch the last occurrence of an id wins.
--   * A posted row copies my edits (category, note, overrides) from the pending row it replaces.
--     It is inserted before the removals run, so the pending row is still there to copy from.
--   * A row for an account this Item doesn't have aborts the whole batch (accounts are refreshed
--     before applying, so this means something is wrong and nothing should be half-written).
--   * Removals only touch rows that belong to this Item.
create function apply_transactions_sync(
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
      category_override, note, income_override, spending_override)
    select v_user, i.account_uuid, i.plaid_transaction_id, i.pending_transaction_id, coalesce(i.pending, false), i.date,
           i.authorized_date, i.amount, i.merchant_name, i.name, i.merchant_key, i.pfc_primary, i.pfc_detailed,
           i.pfc_confidence, i.location,
           p.category_override, p.note, p.income_override, p.spending_override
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

revoke execute on function acquire_sync_lease(uuid, int), release_sync_lease(uuid),
  apply_transactions_sync(uuid, text, text, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function acquire_sync_lease(uuid, int), release_sync_lease(uuid),
  apply_transactions_sync(uuid, text, text, jsonb, jsonb, jsonb) to service_role;
