-- RLS and grants for push_subscriptions and notification_preferences (Testing strategy, layer 2).
-- Synthetic users and endpoints only. Ids differ from the E2E users so both suites can share a local stack.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

-- Two synthetic users.
insert into auth.users (id, email)
values
  ('aaaaaaaa-0001-4000-8000-000000000001', 'me@example.test'),
  ('aaaaaaaa-0002-4000-8000-000000000002', 'someone-else@example.test');

insert into push_subscriptions (user_id, endpoint, p256dh, auth)
values
  ('aaaaaaaa-0001-4000-8000-000000000001', 'https://push.example.test/me', 'p256dh-me', 'auth-me'),
  ('aaaaaaaa-0002-4000-8000-000000000002', 'https://push.example.test/else', 'p256dh-else', 'auth-else');

insert into notification_preferences (user_id, enabled)
values
  ('aaaaaaaa-0001-4000-8000-000000000001', true),
  ('aaaaaaaa-0002-4000-8000-000000000002', true);

select ok((select relrowsecurity from pg_class where oid = 'public.push_subscriptions'::regclass),
  'RLS is enabled on push_subscriptions');
select ok((select relrowsecurity from pg_class where oid = 'public.notification_preferences'::regclass),
  'RLS is enabled on notification_preferences');

-- As me.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0001-4000-8000-000000000001","role":"authenticated"}', true);

select is((select count(*)::int from push_subscriptions), 1, 'I see exactly one subscription');
select is((select user_id::text from push_subscriptions), 'aaaaaaaa-0001-4000-8000-000000000001',
  'and it is mine');
select is((select count(*)::int from notification_preferences), 1, 'I see exactly one preferences row');

select throws_ok(
  $$insert into push_subscriptions (user_id, endpoint, p256dh, auth)
    values ('aaaaaaaa-0002-4000-8000-000000000002', 'https://push.example.test/forged', 'x', 'y')$$,
  '42501', null, 'I cannot insert a subscription for another user');

select lives_ok(
  $$insert into push_subscriptions (user_id, endpoint, p256dh, auth)
    values ('aaaaaaaa-0001-4000-8000-000000000001', 'https://push.example.test/me-2', 'x', 'y')$$,
  'I can insert my own subscription');

update notification_preferences set enabled = false where user_id = 'aaaaaaaa-0002-4000-8000-000000000002';
delete from push_subscriptions where user_id = 'aaaaaaaa-0002-4000-8000-000000000002';

-- As someone else.
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0002-4000-8000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from push_subscriptions), 1, 'my delete did not touch the other user''s subscription');
select is((select enabled from notification_preferences), true, 'my update did not touch the other user''s preferences');
select is((select count(*)::int from push_subscriptions where endpoint like '%/me%'), 0,
  'the other user cannot see my subscriptions');

-- As a user id with no rows.
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0003-4000-8000-000000000003","role":"authenticated"}', true);
select is((select count(*)::int from push_subscriptions), 0, 'a stranger sees no subscriptions');
select is((select count(*)::int from notification_preferences), 0, 'a stranger sees no preferences');

-- As anon: no grants at all.
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok('select count(*) from push_subscriptions', '42501', null, 'anon cannot read push_subscriptions');
select throws_ok('select count(*) from notification_preferences', '42501', null,
  'anon cannot read notification_preferences');

-- As the service role (cron, push delivery).
reset role;
set local role service_role;
-- Scoped to this test's users: a local database may also hold the E2E users' rows.
select is((select count(*)::int from push_subscriptions where user_id::text like 'aaaaaaaa-%'), 3, 'the service role sees every subscription');
select is((select count(*)::int from notification_preferences where user_id::text like 'aaaaaaaa-%'), 2, 'the service role sees every preferences row');

select * from finish();
rollback;
