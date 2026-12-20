import { addDateKeyDays, safeTimeZone, zonedDateKey, zonedDateTimeToUtc } from "@/lib/time-zone";
import { dayPhrase, type AlertCandidate } from "./alerts";

// Daily balance_snapshots rows (M2). Balances pass through as stored; no arithmetic happens here.

/** settings.time_zone's default, for a user with no settings row yet. */
export const SNAPSHOT_DEFAULT_TIME_ZONE = "America/New_York";

export type SnapshotAccount = {
  id: string;
  user_id: string;
  item_id: string;
  current_balance: number | null;
  available_balance: number | null;
};

export type SnapshotRow = {
  user_id: string;
  account_id: string;
  snapshot_date: string;
  current_balance: number | null;
  available_balance: number | null;
};

/**
 * One row per account of a live (not revoked) Item that has a balance, dated today in its
 * owner's time zone. Hidden accounts are kept: hiding changes the list, not net worth.
 */
export function snapshotRows(
  accounts: SnapshotAccount[],
  liveItemIds: Set<string>,
  timeZoneByUser: Map<string, string>,
  now: Date
): SnapshotRow[] {
  return accounts
    .filter((a) => liveItemIds.has(a.item_id))
    .filter((a) => a.current_balance !== null || a.available_balance !== null)
    .map((a) => ({
      user_id: a.user_id,
      account_id: a.id,
      snapshot_date: zonedDateKey(now, safeTimeZone(timeZoneByUser.get(a.user_id), SNAPSHOT_DEFAULT_TIME_ZONE)),
      current_balance: a.current_balance,
      available_balance: a.available_balance,
    }));
}

/** The job runs at 23:30; past 01:00 a missing row for yesterday isn't just a late run. */
const MISSED_GRACE_HOUR = 1;

/**
 * The daily snapshot stopped (plan: M5, missed jobs alert). `latest` is the newest snapshot dated
 * yesterday or earlier. The snapshot is the only source of balance history, so a missed day is gone
 * for good; the alert is keyed by the first missed day, so one outage is one alert.
 */
export function snapshotMissedAlert(latest: string | null, now: Date, timeZone: string): AlertCandidate | null {
  // Never written: nothing has stopped (a new setup, or a user with no accounts yet).
  if (!latest) return null;
  const tz = safeTimeZone(timeZone, SNAPSHOT_DEFAULT_TIME_ZONE);
  const today = zonedDateKey(now, tz);
  const yesterday = addDateKeyDays(today, -1);
  if (latest >= yesterday) return null;
  if (now < zonedDateTimeToUtc(today, tz, MISSED_GRACE_HOUR)) return null;

  const missedFrom = addDateKeyDays(latest, 1);
  return {
    type: "snapshot_missed",
    dedupeKey: missedFrom,
    title: missedFrom === yesterday ? "Last night’s balance snapshot didn’t run" : `No balance snapshot since ${dayPhrase(latest, today)}`,
    body: "Balance history for a missed day can’t be filled in later. Check the snapshot job on cron-job.org and the Vercel function log.",
    url: "/accounts",
    payload: { lastSnapshot: latest, missedFrom },
  };
}
