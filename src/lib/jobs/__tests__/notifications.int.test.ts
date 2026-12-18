import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { VaultPush } from "@/lib/notifications/push";
import { createTestUser, deleteTestUser, localAdmin } from "@/test/db";
import { collegeStudent } from "@/test/scenario";
import { seedScenario } from "@/test/seed-scenario";
import { runNotifications } from "../notifications";

// Layer 3: the 15-minute notifications tick against the seeded scenario in local Supabase.
// Push delivery is faked; quiet hours default to 22:00–08:00 America/New_York.

let db: SupabaseClient;
let userId: string;
const scenario = collegeStudent();
const NOON_NY = new Date("2026-12-18T17:00:00Z");
const LATE_NY = new Date("2026-12-19T04:00:00Z"); // 23:00 Dec 18 in New York: quiet hours
const MORNING_NY = new Date("2026-12-19T13:30:00Z"); // 08:30 Dec 19 in New York

function fakeSend() {
  const sent: VaultPush[] = [];
  const send = vi.fn(async (_userId: string, push: VaultPush) => {
    sent.push(push);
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

describe("runNotifications", () => {
  it("records each alert once, and pushes nothing while alert pushes are off (before Gate B)", async () => {
    const { send } = fakeSend();
    const first = await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: false });
    const second = await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: false });

    expect((await alerts()).map((a) => a.type)).toEqual(["large_charge", "possible_duplicate", "statement_due"]);
    expect(first).toMatchObject({ created: 3, pushed: 0 });
    expect(second).toMatchObject({ created: 0, pushed: 0 });
    expect(send).not.toHaveBeenCalled();
    expect((await alerts()).every((a) => a.pushed_at === null && a.created_at.startsWith("2026-12-18T17:00"))).toBe(true);
  });

  it("pushes new alerts at once outside quiet hours when pushes are on", async () => {
    const { sent, send } = fakeSend();
    const result = await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: true });

    expect(result).toMatchObject({ created: 3, pushed: 3 });
    expect(sent.map((p) => p.kind).sort()).toEqual(["large_charge", "possible_duplicate", "statement_due"]);
    expect(sent.find((p) => p.kind === "large_charge")).toMatchObject({ title: "$310.00 at Skyward Air", url: "/home" });
    expect((await alerts()).every((a) => a.pushed_at !== null)).toBe(true);
  });

  it("holds alerts during quiet hours, then delivers them after", async () => {
    const { sent, send } = fakeSend();
    expect(await runNotifications({ db, now: () => LATE_NY, send, pushAlerts: true })).toMatchObject({ created: 3, pushed: 0 });
    expect(send).not.toHaveBeenCalled();

    expect(await runNotifications({ db, now: () => MORNING_NY, send, pushAlerts: true })).toMatchObject({ created: 0, pushed: 3 });
    expect(sent).toHaveLength(3);
    expect(await runNotifications({ db, now: () => MORNING_NY, send, pushAlerts: true })).toMatchObject({ pushed: 0 });
  });

  it("never pushes a dismissed alert or one held for more than a day", async () => {
    const { send } = fakeSend();
    await runNotifications({ db, now: () => LATE_NY, send, pushAlerts: true });
    await db.from("alerts").update({ dismissed_at: LATE_NY.toISOString() }).eq("user_id", userId).eq("type", "large_charge");
    await db.from("alerts").update({ created_at: "2026-12-17T00:00:00Z" }).eq("user_id", userId).eq("type", "statement_due");

    const result = await runNotifications({ db, now: () => MORNING_NY, send, pushAlerts: true });
    expect(result.pushed).toBe(1);
    expect(send.mock.calls.map(([, push]) => push.kind)).toEqual(["possible_duplicate"]);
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
    await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: false });
    expect(sent.map((p) => p.kind)).toEqual(["connection_broken"]);
  });

  it("skips users whose connections are all revoked", async () => {
    await db.from("plaid_items").update({ status: "revoked" }).eq("user_id", userId);
    const { send } = fakeSend();
    expect(await runNotifications({ db, now: () => NOON_NY, send, pushAlerts: true })).toMatchObject({ created: 0 });
    expect(await alerts()).toEqual([]);
  });
});
