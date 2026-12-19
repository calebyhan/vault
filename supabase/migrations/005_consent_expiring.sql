-- M5: a push a week before a bank's access ends (plan: M5, show when a bank's access is about to
-- expire). Its own switch, on by default like every alert type. The table's grants are table-wide,
-- so the new column needs none of its own.
alter table notification_preferences
  add column consent_expiring_enabled boolean not null default true;
