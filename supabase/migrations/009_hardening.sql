-- Security hardening (Dec 28, 2026).

-- As 004, except that a merchant is judged by the bank's text too. merchant_key drops processor
-- prefixes, so "PAYPAL *JOHN DOE" is queued as "john doe" and nothing in the key says it's a person.
-- One such charge keeps the key out of the queue for good. Mirrors P2P in lib/finance/recap-facts.
create or replace function pending_ai_merchants(p_limit int)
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
    and not exists (
      select 1 from transactions p
      where p.user_id = t.user_id
        and p.merchant_key = t.merchant_key
        and concat_ws(' ', p.merchant_key, p.merchant_name, p.name)
            ~* '(zelle|venmo|cash ?app|paypal|apple cash|\mpp ?\*|\mwire (to|from|in|out|transfer|type)\M)'
    )
    and not exists (select 1 from merchant_ai_categories a where a.merchant_key = t.merchant_key)
    and not exists (select 1 from merchant_rules r where r.user_id = t.user_id and r.merchant_key = t.merchant_key)
  group by t.merchant_key
  order by count(*) desc, t.merchant_key
  limit p_limit;
$$;

-- The shared tables hold no user_id, but their rows exist because of what someone holds and where
-- they shop. Show a user only the rows their own data points at. The jobs use the service role,
-- which RLS doesn't apply to.
drop policy read_securities on securities;
create policy read_held_securities on securities for select to authenticated
  using (exists (
    select 1 from holdings h
    where h.plaid_security_id = securities.plaid_security_id and h.user_id = (select auth.uid())
  ));

drop policy read_merchant_ai_categories on merchant_ai_categories;
create policy read_own_merchant_ai_categories on merchant_ai_categories for select to authenticated
  using (exists (
    select 1 from transactions t
    where t.merchant_key = merchant_ai_categories.merchant_key and t.user_id = (select auth.uid())
  ));
