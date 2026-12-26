import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { VaultPush } from "@/lib/notifications/push";
import { createTestUser, deleteTestUser, localAdmin } from "@/test/db";
import { collegeStudent } from "@/test/scenario";
import { seedScenario } from "@/test/seed-scenario";
import { runNotifications } from "../notifications";

// Layer 3: the 15-minute notifications tick against the seeded scenario in local Supabase.
// Push delivery is faked; quiet hours default to 22:00–08:00 America/New_York. The tick processes
// every user in the database (the E2E seed may be there too), so assertions look at this user only.

let db: SupabaseClient;
let userId: string;
const scenario = collegeStudent();
const NOON_NY = new Date("2026-12-18T17:00:00Z");
const LATE_NY = new Date("2026-12-19T04:00:00Z"); // 23:00 Dec 18 in New York: quiet hours
const MORNING_NY = new Date("2026-12-19T13:30:00Z"); // 08:30 Dec 19 in New York

function fakeSend() {
  const sent: VaultPush[] = [];
  const send = vi.fn(async (to: string, push: VaultPush) => {
    if (to === userId) sent.push(push);
    return { sent: 1, skipped: null };
  });
  return { sent, send };
}

async function alerts() {
  const { data, error } = await db.from("alerts").select("type, dedupe_key, pushed_at, created_at").eq("user_id", userId).order("type");
  if (error) throw error;
  return data;
}

beforeEach(async () => {
  db = localAdmin();
  if (userId) await deleteTestUser(db, userId);
  userId = await createTestUser(db);
  await seedScenario(db, userId, scenario);
});

afterAll(async () => {
  if (userId) await deleteTestUser(db, userId);
});

async function snapshotOn(date: string) {
  const { data: account, error } = await db.from("accounts").select("id").eq("user_id", userId).limit(1).single();
  if (error) throw error;
  const write = await db.from("balance_snapshots").insert({ user_id: userId, account_id: account.id, snapshot_date: date, current_balance: 100 });
  if (write.error) throw write.error;
}

describe("runNotifications: refunds I'm expecting", () => {
  const run = (send: ReturnType<typeof fakeSend>["send"], now = NOON_NY) => runNotifications({ db, now: () => now, send, pushAlerts: true, pushRecaps: false });
  const expectBy = async (id: string, by: string | null) => {
    const { error } = await db.from("transactions").update({ refund_expected_by: by }).eq("plaid_transaction_id", `${userId}-${id}`);
    if (error) throw error;
  };
  const credit = async (cents: number, key: string) => {
    const { data: charge } = await db.from("transactions").select("account_id").eq("plaid_transaction_id", `${userId}-flight`).single();
    const { error } = await db.from("transactions").insert({
      user_id: userId, account_id: charge!.account_id, plaid_transaction_id: `${userId}-credit-${cents}`, pending: false, date: "2026-12-18",
      amount: (-cents / 100).toFixed(2), name: "CREDIT", merchant_name: "Skyward Air", merchant_key: key, pfc_primary: "TRAVEL", pfc_confidence: "HIGH",
    });
    if (error) throw error;
  };
  const refundRows = async () => {
    const { data, error } = await db.from("alerts").select("dedupe_key, dismissed_at, pushed_at").eq("user_id", userId).eq("type", "refund_overdue").order("dedupe_key");
    if (error) throw error;
    return data;
  };

  it("nudges once when the date passes with nothing back, linking to the charge", async () => {
    const { sent, send } = fakeSend();
    await expectBy("flight", "2026-12-18");
    await run(send);
    expect(await refundRows()).toEqual([]);

    await expectBy("flight", "2026-12-17");
    await run(send);
    await run(send);
    expect((await refundRows()).map((a) => a.dedupe_key)).toEqual([`${userId}-flight:2026-12-17`]);
    expect(sent.filter((p) => p.kind === "refund_overdue")).toEqual([
      expect.objectContaining({ title: "No refund from Skyward Air yet", url: `/activity?tx=${userId}-flight` }),
    ]);
  });

  it("clears the nudge when the refund arrives, before a held push goes out", async () => {
    const { sent, send } = fakeSend();
    await expectBy("flight", "2026-12-17");
    await run(send, LATE_NY); // recorded, held by quiet hours
    expect(await refundRows()).toEqual([expect.objectContaining({ dismissed_at: null, pushed_at: null })]);
    await credit(31_000, "skyward air");
    await run(send, MORNING_NY);
    expect((await refundRows())[0].dismissed_at).not.toBeNull();
    expect(sent.filter((p) => p.kind === "refund_overdue")).toEqual([]);
  });

  it("clears it when I stop waiting, and can nudge again about a later date", async () => {
    const { send } = fakeSend();
    await expectBy("flight", "2026-12-16");
    await run(send);
    await expectBy("flight", null);
    await run(send);
    expect((await refundRows())[0].dismissed_at).not.toBeNull();
    await expectBy("flight", "2026-12-17");
    await run(send);
    expect((await refundRows()).map((a) => [a.dedupe_key.split(":")[1], a.dismissed_at === null])).toEqual([["2026-12-16", false], ["2026-12-17", true]]);
  });
});

describe("runNotifications", () => {
  // NOON_NY is Dec 18: last night's snapshot is dated Dec 17.
  it("records a missed snapshot once when the newest row is older than yesterday (M5)", async () => {
    const { send } = fakeSend();
    await snapshotOn("2026-12-16");
    await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: false, pushRecaps: false });
    await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: false, pushRecaps: false });
    expect((await alerts()).filter((a) => a.type === "snapshot_missed")).toEqual([expect.objectContaining({ dedupe_key: "2026-12-17" })]);
  });

  it("records nothing when last night's snapshot is there", async () => {
    const { send } = fakeSend();
    await snapshotOn("2026-12-16");
    await snapshotOn("2026-12-17");
    await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: false, pushRecaps: false });
    expect((await alerts()).map((a) => a.type)).not.toContain("snapshot_missed");
  });

  it("records each alert once, and pushes nothing while alert pushes are off (before Gate B)", async () => {
    const { send } = fakeSend();
    await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: false, pushRecaps: false });
    expect((await alerts()).map((a) => a.type)).toEqual(["large_charge", "possible_duplicate", "statement_due"]);
    await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: false, pushRecaps: false });
    expect(await alerts()).toHaveLength(3);
    expect(send).not.toHaveBeenCalled();
    expect((await alerts()).every((a) => a.pushed_at === null && a.created_at.startsWith("2026-12-18T17:00"))).toBe(true);
  });

  it("pushes new alerts at once outside quiet hours when pushes are on", async () => {
    const { sent, send } = fakeSend();
    await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: true, pushRecaps: false });

    expect(sent.map((p) => p.kind).sort()).toEqual(["large_charge", "possible_duplicate", "statement_due"]);
    // The push opens the charge itself (alertHref), by the Plaid id the seed gave it.
    expect(sent.find((p) => p.kind === "large_charge")).toMatchObject({ title: "$310.00 at Skyward Air", url: `/activity?tx=${userId}-flight` });
    expect((await alerts()).every((a) => a.pushed_at !== null)).toBe(true);
  });

  it("holds alerts during quiet hours, then delivers them after", async () => {
    const { sent, send } = fakeSend();
    await runNotifications({ db, now: () => LATE_NY, send, pushAlerts: true, pushRecaps: false });
    expect(await alerts()).toHaveLength(3);
    expect(sent).toHaveLength(0);

    await runNotifications({ db, now: () => MORNING_NY, send, pushAlerts: true, pushRecaps: false });
    expect(sent).toHaveLength(3);
    await runNotifications({ db, now: () => MORNING_NY, send, pushAlerts: true, pushRecaps: false });
    expect(sent).toHaveLength(3);
  });

  it("never pushes a dismissed alert or one held for more than a day", async () => {
    const { send } = fakeSend();
    await runNotifications({ db, now: () => LATE_NY, send, pushAlerts: true, pushRecaps: false });
    await db.from("alerts").update({ dismissed_at: LATE_NY.toISOString() }).eq("user_id", userId).eq("type", "large_charge");
    await db.from("alerts").update({ created_at: "2026-12-17T00:00:00Z" }).eq("user_id", userId).eq("type", "statement_due");

    const { sent: later, send: sendLater } = fakeSend();
    await runNotifications({ db, now: () => MORNING_NY, send: sendLater, pushAlerts: true, pushRecaps: false });
    expect(later.map((p) => p.kind)).toEqual(["possible_duplicate"]);
  });

  it("still delivers a held connection alert when other pushes are off", async () => {
    const { item } = { item: (await db.from("plaid_items").select("id").eq("user_id", userId).limit(1).single()).data! };
    await db.from("alerts").insert({
      user_id: userId,
      type: "connection_broken",
      dedupe_key: `${item.id}:ITEM_LOGIN_REQUIRED`,
      payload: { title: "Chase needs reconnecting", body: "Reconnect it.", url: "/accounts" },
      created_at: NOON_NY.toISOString(),
    });
    const { sent, send } = fakeSend();
    await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: false, pushRecaps: false });
    expect(sent.map((p) => p.kind)).toEqual(["connection_broken"]);
  });

  it("pushes a weekly recap only when recap pushes are on, after quiet hours, separately from alerts", async () => {
    await db.from("alerts").insert({
      user_id: userId,
      type: "weekly_recap",
      dedupe_key: "2026-12-07",
      payload: { title: "Last week: $103 spent, right at usual", body: "You spent $103 last week.", url: "/home#recap" },
      created_at: NOON_NY.toISOString(),
    });
    const { sent, send } = fakeSend();
    await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: true, pushRecaps: false });
    expect(sent.map((p) => p.kind)).not.toContain("weekly_recap");

    await runNotifications({ db, now: () => LATE_NY, send, pushAlerts: false, pushRecaps: true });
    expect(sent.map((p) => p.kind)).not.toContain("weekly_recap");

    await runNotifications({ db, now: () => MORNING_NY, send, pushAlerts: false, pushRecaps: true });
    expect(sent.filter((p) => p.kind === "weekly_recap")).toEqual([
      { kind: "weekly_recap", dedupeKey: "2026-12-07", title: "Last week: $103 spent, right at usual", body: "You spent $103 last week.", url: "/home#recap" },
    ]);
  });

  it("skips users whose connections are all revoked", async () => {
    await db.from("plaid_items").update({ status: "revoked" }).eq("user_id", userId);
    const { sent, send } = fakeSend();
    await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: true, pushRecaps: false });
    expect(await alerts()).toEqual([]);
    expect(sent).toEqual([]);
  });
});
