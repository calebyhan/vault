import { describe, expect, it } from "vitest";
import { snapshotRows, type SnapshotAccount } from "../snapshots";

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
