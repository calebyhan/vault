import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseActivityParams } from "@/lib/activity/params";
import { createTestUser, deleteTestUser, localAdmin } from "@/test/db";
import { collegeStudent } from "@/test/scenario";
import { seedScenario } from "@/test/seed-scenario";
import { getActivityPage } from "../activity";

// Layer 3: Activity's queries against the seeded scenario (54 transactions).

let db: SupabaseClient;
let userId: string;
const scenario = collegeStudent();
const now = scenario.now;
const filter = (p: Record<string, string> = {}) => parseActivityParams(p);
const ids = (page: Awaited<ReturnType<typeof getActivityPage>>) => page.days.flatMap((d) => d.rows.map((r) => r.id));

beforeAll(async () => {
  db = localAdmin();
  userId = await createTestUser(db);
  await seedScenario(db, userId, scenario);
});

afterAll(async () => {
  if (userId) await deleteTestUser(db, userId);
});

describe("getActivityPage", () => {
  it("pages 50 rows at a time without ever splitting a day across pages", async () => {
    const first = await getActivityPage(db, userId, filter(), null, now);
    expect(first.nextCursor).not.toBeNull();
    const second = await getActivityPage(db, userId, filter(), first.nextCursor, now);
    expect(second.nextCursor).toBeNull();

    const all = [...ids(first), ...ids(second)];
    expect(all).toHaveLength(scenario.txs.length);
    expect(new Set(all).size).toBe(scenario.txs.length);
    const firstDays = new Set(first.days.map((d) => d.date));
    expect(second.days.some((d) => firstDays.has(d.date))).toBe(false);
    expect(first.days[0].heading).toBe("Thu, Dec 17");
  });

  it("summarizes this month when nothing is filtered", async () => {
    const page = await getActivityPage(db, userId, filter(), null, now);
    // December 1–18: 21 transactions, $725.23 of it spending (worked out in the Recurring tests).
    expect(page.summary).toEqual({ text: "December: $725.23 spent, 21 transactions" });
  });

  it("filters by category and sums what matches", async () => {
    const page = await getActivityPage(db, userId, filter({ cat: "TRAVEL" }), null, now);
    expect(page.days.flatMap((d) => d.rows.map((r) => r.merchant))).toEqual(["Skyward Air"]);
    expect(page.summary).toEqual({ text: "$310.00 spent, 1 matching transaction" });
  });

  it("searches names and amounts", async () => {
    const door = await getActivityPage(db, userId, filter({ q: "door" }), null, now);
    expect(new Set(door.days.flatMap((d) => d.rows.map((r) => r.merchant)))).toEqual(new Set(["DoorDash"]));
    const amount = await getActivityPage(db, userId, filter({ q: "14.85" }), null, now);
    expect(new Set(amount.days.flatMap((d) => d.rows.map((r) => r.merchant)))).toEqual(new Set(["Chipotle"]));
  });

  it("hides transfers and card payments but keeps money from my parents", async () => {
    const page = await getActivityPage(db, userId, filter({ transfers: "hidden", range: "custom", from: "2026-11-30", to: "2026-12-05" }), null, now);
    const merchants = page.days.flatMap((d) => d.rows.map((r) => r.merchant));
    expect(merchants).toContain("ZELLE FROM J DOE");
    expect(merchants).not.toContain("CHASE CREDIT CRD AUTOPAY");
    expect(merchants).not.toContain("AUTOMATIC PAYMENT - THANK");
  });

  it("filters by merchant (See all charges) and by flags", async () => {
    const merchant = await getActivityPage(db, userId, filter({ merchant: "spotify" }), null, now);
    expect(merchant.days.flatMap((d) => d.rows.map((r) => r.merchant))).toEqual(["Spotify", "Spotify"]);

    const pending = await getActivityPage(db, userId, filter({ flags: "pending" }), null, now);
    expect(pending.days.flatMap((d) => d.rows.map((r) => r.merchant))).toEqual(["DoorDash"]);

    await db.from("transactions").update({ note: "split with roommate" }).eq("plaid_transaction_id", `${userId}-chipotle-now`);
    const noted = await getActivityPage(db, userId, filter({ flags: "note", q: "roommate" }), null, now);
    expect(noted.days.flatMap((d) => d.rows.map((r) => r.merchant))).toEqual(["Chipotle"]);
  });

  it("says where a refund stands on its row, and filters to the ones still out", async () => {
    const set = (id: string, by: string | null) => db.from("transactions").update({ refund_expected_by: by }).eq("plaid_transaction_id", `${userId}-${id}`);
    // Headphones came back in the scenario; the flight hasn't. The old charge is outside every other window.
    const { data: flight } = await db.from("transactions").select("account_id").eq("plaid_transaction_id", `${userId}-flight`).single();
    await db.from("transactions").insert({ user_id: userId, account_id: flight!.account_id, plaid_transaction_id: `${userId}-old`, pending: false, date: "2026-03-01", amount: "80.00", name: "OLD ORDER", merchant_key: "old order" });
    try {
      await Promise.all([set("headphones", "2026-12-01"), set("flight", "2026-12-30"), set("old", "2026-12-01")]);
      const all = await getActivityPage(db, userId, filter({ flags: "refund" }), null, now);
      expect(all.days.flatMap((d) => d.rows.map((r) => [r.merchant, r.refund]))).toEqual([["Skyward Air", "Refund by Dec 30"], ["OLD ORDER", "Refund late"]]);
      const amazon = await getActivityPage(db, userId, filter({ merchant: "amazon" }), null, now);
      expect(amazon.days.flatMap((d) => d.rows.map((r) => [r.inflow, r.refund]))).toEqual([[true, null], [false, "Refunded"]]);
    } finally {
      await Promise.all([set("headphones", null), set("flight", null)]);
      await db.from("transactions").delete().eq("plaid_transaction_id", `${userId}-old`);
    }
    expect((await getActivityPage(db, userId, filter({ flags: "refund" }), null, now)).days).toEqual([]);
  });
});
