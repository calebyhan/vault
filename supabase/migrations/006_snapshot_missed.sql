-- M5: a push when the daily balance snapshot misses a day (plan: M5, missed jobs alert). Its own
-- switch, on by default like every alert type; the table's grants are table-wide.
alter table notification_preferences
  add column snapshot_missed_enabled boolean not null default true;
