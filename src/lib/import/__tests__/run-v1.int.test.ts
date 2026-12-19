import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { runV1Import } from "@/lib/import/run-v1";
import type { V1Row } from "@/lib/import/v1";
import { createTestUser, deleteTestUser, localAdmin } from "@/test/db";
import { collegeStudent } from "@/test/scenario";
import { seedScenario } from "@/test/seed-scenario";

// Layer 3: the v1 import against the seeded scenario, whose Plaid history starts Oct 20, 2026
// (Amex), Oct 25 (Freedom) and Nov 1 (checking). The v1 history is synthetic: it repeats the
// scenario's weekly DoorDash, Chipotle (Amex) and Trader Joe's (Freedom) charges, plus older rows.

let db: SupabaseClient;
let userId: string;
const scenario = collegeStudent();
let id = 0;

const row = (date: string, merchant: string, amount: number, o: Partial<V1Row> = {}): V1Row => ({
  id: ++id,
  date,
  merchant,
  amount,
  category: merchant === "Trader Joe's" ? "Groceries" : "Dining",
  transaction_type: "purchase",
  raw_description: merchant.toUpperCase(),
  original_currency: "USD",
  usd_amount: amount,
  ...o,
});
const day = (monday: string, offset: number) => new Date(Date.parse(`${monday}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);

function v1History(): V1Row[] {
  const overlap = Array.from({ length: 8 }, (_, w) => {
    const monday = day("2026-10-19", w * 7);
    return [row(day(monday, 1), "DoorDash", 23.4), row(day(monday, 2), "Chipotle", 14.85), row(day(monday, 6), "Trader Joe's", 46.3)];
  }).flat();
  return [
    row("2026-09-01", "DoorDash", 18), // Amex, by merchant
    row("2026-09-02", "Trader Joe's", 30), // Freedom, by merchant
    row("2026-09-03", "Bike Shop", 120, { category: "Shopping" }), // the majority account: Amex
    row("2026-09-04", "Zelle", 40, { transaction_type: "transfer", category: "Other" }), // left out
    row("2026-09-05", "Campus Payroll", 300, { transaction_type: "income", category: "Other" }), // no account to place it in
    row("2026-10-22", "Trader Joe's", 12), // Freedom's Plaid history starts Oct 25: imported
    row("2026-10-26", "Trader Joe's", 13), // after that: Plaid has it
    row("2001-02-20", "Bad Date", 5),
    ...overlap,
  ];
}

async function imported() {
  const { data, error } = await db
    .from("v_transactions")
    .select("date, amount, merchant_name, effective_category, pfc_confidence, account_id, source")
    .eq("user_id", userId)
    .eq("source", "csv_v1")
    .order("date");
  if (error) throw error;
  return data;
}

let accountIds: Map<string, string>;

beforeEach(async () => {
  db = localAdmin();
  if (userId) await deleteTestUser(db, userId);
  userId = await createTestUser(db);
  await seedScenario(db, userId, scenario);
  const { data } = await db.from("accounts").select("id, name").eq("user_id", userId);
  accountIds = new Map((data ?? []).map((a) => [String(a.name), String(a.id)]));
});

afterAll(async () => {
  if (userId) await deleteTestUser(db, userId);
});

describe("runV1Import", () => {
  it("a dry run reports what it would do and writes nothing", async () => {
    const report = await runV1Import({ db, userId, v1Rows: v1History(), write: false });
    expect(report).toEqual({
      read: 32,
      skipped: { transfers: 1, badDates: 1, zero: 0 },
      overlap: 26, // from Oct 20, Plaid's first date: the 24 weekly charges, plus Oct 22 and Oct 26
      matched: 24,
      dominant: { account: "Amex Gold", share: 0.67 },
      imported: 5,
      alreadyInPlaid: 25,
      unassigned: 0,
      byAccount: [
        { account: "Amex Gold", count: 3, from: "2026-09-01", to: "2026-09-05" },
        { account: "Chase Freedom", count: 2, from: "2026-09-02", to: "2026-10-22" },
      ],
      written: null,
    });
    expect(await imported()).toEqual([]);
  });

  it("writes only the rows older than each account's Plaid history, on the inferred account, with PFC categories", async () => {
    const report = await runV1Import({ db, userId, v1Rows: v1History(), write: true });
    expect(report.written).toBe(5);
    expect(await imported()).toEqual([
      { date: "2026-09-01", amount: 18, merchant_name: "DoorDash", effective_category: "FOOD_AND_DRINK", pfc_confidence: "MEDIUM", account_id: accountIds.get("Gold"), source: "csv_v1" },
      { date: "2026-09-02", amount: 30, merchant_name: "Trader Joe's", effective_category: "FOOD_AND_DRINK", pfc_confidence: "MEDIUM", account_id: accountIds.get("Freedom"), source: "csv_v1" },
      { date: "2026-09-03", amount: 120, merchant_name: "Bike Shop", effective_category: "GENERAL_MERCHANDISE", pfc_confidence: "MEDIUM", account_id: accountIds.get("Gold"), source: "csv_v1" },
      { date: "2026-09-05", amount: -300, merchant_name: "Campus Payroll", effective_category: "INCOME", pfc_confidence: "MEDIUM", account_id: accountIds.get("Gold"), source: "csv_v1" },
      { date: "2026-10-22", amount: 12, merchant_name: "Trader Joe's", effective_category: "FOOD_AND_DRINK", pfc_confidence: "MEDIUM", account_id: accountIds.get("Freedom"), source: "csv_v1" },
    ]);
  });

  it("can be rerun: a second write replaces the first, and Plaid's rows are never touched", async () => {
    const before = (await db.from("transactions").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("source", "plaid")).count;
    await runV1Import({ db, userId, v1Rows: v1History(), write: true });
    await runV1Import({ db, userId, v1Rows: v1History(), write: true });
    expect(await imported()).toHaveLength(5);
    expect((await db.from("transactions").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("source", "plaid")).count).toBe(before);
  });
});
