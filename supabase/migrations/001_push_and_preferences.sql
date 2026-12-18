-- Web Push subscriptions and notification preferences.
-- Shapes from axis 030_notifications.sql; grants follow axis 011/013/017
-- (RLS on every table, explicit grants to authenticated and service_role).
-- Vault has no profiles table, so rows reference auth.users directly.

create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index push_subscriptions_user_idx on push_subscriptions (user_id);

-- One toggle per alert type (Push alerts + Weekly recap). Quiet hours and the time zone
-- used for them live in the settings table (M1); timezone here is the device's, as in axis.
create table notification_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  enabled boolean not null default false,
  statement_due_enabled boolean not null default true,
  high_utilization_enabled boolean not null default true,
  price_increase_enabled boolean not null default true,
  large_charge_enabled boolean not null default true,
  possible_duplicate_enabled boolean not null default true,
  connection_broken_enabled boolean not null default true,
  weekly_recap_enabled boolean not null default true,
  timezone text not null default 'UTC',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table push_subscriptions enable row level security;
alter table notification_preferences enable row level security;

create policy "users_manage_own_push_subscriptions"
  on push_subscriptions for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "users_manage_own_notification_preferences"
  on notification_preferences for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Explicit grants; anon gets nothing on any vault table.
revoke all on table push_subscriptions, notification_preferences from anon;
grant select, insert, update, delete on table push_subscriptions, notification_preferences to authenticated;
grant select, insert, update, delete on table push_subscriptions, notification_preferences to service_role;
