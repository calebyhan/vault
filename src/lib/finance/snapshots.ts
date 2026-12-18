import { safeTimeZone, zonedDateKey } from "@/lib/time-zone";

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
