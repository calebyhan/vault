-- The snapshot_missed push switch (M5): on by default, and mine to change like the others.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into auth.users (id, email) values ('aaaaaaaa-0061-4000-8000-000000000061', 'snapshot@example.test');
insert into notification_preferences (user_id, enabled) values ('aaaaaaaa-0061-4000-8000-000000000061', true);

select col_not_null('public', 'notification_preferences', 'snapshot_missed_enabled', 'the switch is never null');
select is((select snapshot_missed_enabled from notification_preferences where user_id = 'aaaaaaaa-0061-4000-8000-000000000061'),
  true, 'it starts on, like every alert type');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0061-4000-8000-000000000061","role":"authenticated"}', true);
update notification_preferences set snapshot_missed_enabled = false where user_id = 'aaaaaaaa-0061-4000-8000-000000000061';
select is((select snapshot_missed_enabled from notification_preferences where user_id = 'aaaaaaaa-0061-4000-8000-000000000061'),
  false, 'I can turn it off');

select * from finish();
rollback;
