import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, localAdmin } from "@/test/db";
import { collegeStudent, IDS } from "@/test/scenario";
import { seedScenario } from "@/test/seed-scenario";
import { getAccountsFinance } from "../accounts";

// Layer 3: net worth's history from balance_snapshots. The scenario's net worth is $6,776.

let db: SupabaseClient;
let userId: string;
let accountIds: Map<string, string>;
const scenario = collegeStudent();
const day = (back: number) => new Date(Date.UTC(2026, 11, 18 - back)).toISOString().slice(0, 10);

/** $1,000 in checking and $400 in savings on each day given. */
async function snapshots(daysBack: number[]) {
  await db.from("balance_snapshots").delete().eq("user_id", userId);
  const { error } = await db.from("balance_snapshots").insert(
    daysBack.flatMap((back) => [
      { user_id: userId, account_id: accountIds.get(IDS.checking), snapshot_date: day(back), current_balance: "1000.00", available_balance: "1000.00" },
      { user_id: userId, account_id: accountIds.get(IDS.savings), snapshot_date: day(back), current_balance: "400.00", available_balance: "400.00" },
    ])
  );
  if (error) throw new Error(error.message);
}

beforeAll(async () => {
  db = localAdmin();
  userId = await createTestUser(db);
  ({ accountIds } = await seedScenario(db, userId, scenario));
});

afterAll(async () => {
  if (userId) await deleteTestUser(db, userId);
});

describe("getAccountsFinance: net worth over time", () => {
  it("counts each account once when the day compared with is the day history began", async () => {
    await snapshots([30]);
    const { netWorth } = await getAccountsFinance(db, userId, scenario.now);
    expect(netWorth.change).toBe("Up $5,376 since Nov 18"); // 6,776 − 1,400
  });

  it("says when history starts before there's a month of it, and draws no chart", async () => {
    await snapshots([10, 9, 8]);
    const finance = await getAccountsFinance(db, userId, scenario.now);
    expect(finance.netWorth.change).toBe("History starts Dec 8");
    expect(finance.history).toBeNull();
  });

  it("draws the last year once there's a month, past PostgREST's 1000-row page", async () => {
    await snapshots(Array.from({ length: 600 }, (_, i) => i + 1));
    const { history } = await getAccountsFinance(db, userId, scenario.now);
    expect(history!.points).toHaveLength(366);
    expect(history!.points[0]).toMatchObject({ cents: 140_000 });
    expect(history!.points.at(-1)).toMatchObject({ label: "Dec 18", cents: 677_600 });
  });
});
