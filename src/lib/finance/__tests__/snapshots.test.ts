import { describe, expect, it } from "vitest";
import { snapshotMissedAlert, snapshotRows, type SnapshotAccount } from "../snapshots";

const account = (overrides: Partial<SnapshotAccount> = {}): SnapshotAccount => ({
  id: "acct-1",
  user_id: "user-1",
  item_id: "item-1",
  current_balance: 1200.5,
  available_balance: 1100.25,
  ...overrides,
});

const live = new Set(["item-1"]);

describe("snapshotRows", () => {
  it("writes one row per account with both balances, dated in my time zone", () => {
    // 03:30 UTC on Dec 19 is still Dec 18 in New York.
    const rows = snapshotRows([account()], live, new Map([["user-1", "America/New_York"]]), new Date("2026-12-19T03:30:00Z"));
    expect(rows).toEqual([
      { user_id: "user-1", account_id: "acct-1", snapshot_date: "2026-12-18", current_balance: 1200.5, available_balance: 1100.25 },
    ]);
  });

  it("uses the settings default (America/New_York) when I have no settings row", () => {
    const rows = snapshotRows([account()], live, new Map(), new Date("2026-12-19T03:30:00Z"));
    expect(rows[0].snapshot_date).toBe("2026-12-18");
  });

  it("follows each user's own time zone", () => {
    const rows = snapshotRows(
      [account(), account({ id: "acct-2", user_id: "user-2", item_id: "item-1" })],
      live,
      new Map([["user-1", "America/New_York"], ["user-2", "Asia/Tokyo"]]),
      new Date("2026-12-19T03:30:00Z")
    );
    expect(rows.map((r) => r.snapshot_date)).toEqual(["2026-12-18", "2026-12-19"]);
  });

  it("skips accounts of revoked Items and accounts with no balance at all", () => {
    const rows = snapshotRows(
      [
        account({ id: "gone", item_id: "item-revoked" }),
        account({ id: "empty", current_balance: null, available_balance: null }),
        account({ id: "credit", current_balance: 86.4, available_balance: null }),
      ],
      live,
      new Map(),
      new Date("2026-12-18T20:00:00Z")
    );
    expect(rows.map((r) => r.account_id)).toEqual(["credit"]);
  });

  it("keeps hidden accounts: net worth counts them even when the list doesn't show them", () => {
    expect(snapshotRows([account()], live, new Map(), new Date())).toHaveLength(1);
  });

  it("falls back to the default for a time zone the runtime doesn't know", () => {
    const rows = snapshotRows([account()], live, new Map([["user-1", "Mars/Olympus_Mons"]]), new Date("2026-12-19T03:30:00Z"));
    expect(rows[0].snapshot_date).toBe("2026-12-18");
  });
});

describe("snapshotMissedAlert: the daily snapshot stopped (plan: M5)", () => {
  const tz = "America/New_York";
  // Saturday Dec 19, 2026, 09:00 in New York: yesterday is Dec 18.
  const morning = new Date("2026-12-19T14:00:00Z");

  it("says nothing when last night's row is there", () => {
    expect(snapshotMissedAlert("2026-12-18", morning, tz)).toBeNull();
  });

  it("says nothing when no snapshot was ever written: nothing stopped", () => {
    expect(snapshotMissedAlert(null, morning, tz)).toBeNull();
  });

  it("alerts when last night's row is missing, keyed by the first missed day", () => {
    expect(snapshotMissedAlert("2026-12-17", morning, tz)).toEqual({
      type: "snapshot_missed",
      dedupeKey: "2026-12-18",
      title: "Last night’s balance snapshot didn’t run",
      body: "Balance history for a missed day can’t be filled in later. Check the snapshot job on cron-job.org and the Vercel function log.",
      url: "/accounts",
      payload: { lastSnapshot: "2026-12-17", missedFrom: "2026-12-18" },
    });
  });

  it("over a longer outage keeps the same key (one alert), and says since when", () => {
    const later = new Date("2026-12-22T14:00:00Z");
    expect(snapshotMissedAlert("2026-12-17", later, tz)).toMatchObject({ dedupeKey: "2026-12-18", title: "No balance snapshot since Dec 17" });
  });

  it("waits until 01:00 local, so a job running a few minutes late isn't flagged", () => {
    expect(snapshotMissedAlert("2026-12-17", new Date("2026-12-19T05:30:00Z"), tz)).toBeNull(); // 00:30
    expect(snapshotMissedAlert("2026-12-17", new Date("2026-12-19T06:05:00Z"), tz)).not.toBeNull(); // 01:05
  });
});
