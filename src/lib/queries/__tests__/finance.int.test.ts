import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findAlerts } from "@/lib/finance/alerts";
import { weekPace } from "@/lib/finance/pace";
import { radar } from "@/lib/finance/radar";
import { safeToSpend } from "@/lib/finance/safe-to-spend";
import { createTestUser, deleteTestUser, localAdmin } from "@/test/db";
import { collegeStudent } from "@/test/scenario";
import { seedScenario } from "@/test/seed-scenario";
import { loadFinance } from "../finance";

// Layer 3: the query boundary. Seeded from the synthetic scenario, the loaded rows must give the
// same answers the pure finance tests worked out by hand, so the numeric → cents conversion,
// the effective category and every id mapping are right.

let db: SupabaseClient;
let userId: string;
const scenario = collegeStudent();

beforeAll(async () => {
  db = localAdmin();
  userId = await createTestUser(db);
  await seedScenario(db, userId, scenario);
});

afterAll(async () => {
  if (userId) await deleteTestUser(db, userId);
});

describe("loadFinance on the seeded scenario", () => {
  it("gives the same safe to spend and runway as the hand-worked scenario", async () => {
    const data = await loadFinance(db, userId, scenario.now);
    expect(safeToSpend(data, scenario.now)).toMatchObject({
      cashCents: 190_412,
      owedCents: 62_255,
      committedCents: 6_799,
      safeCents: 101_358,
      dailySpendCents: 2_235,
      runwayDays: 45,
    });
  });

  it("gives the same radar, pace and alerts", async () => {
    const data = await loadFinance(db, userId, scenario.now);
    const r = radar(data.streams, data.txs, "2026-12-18");
    expect(r.yearlyTotalCents).toBe(80_988);
    expect(r.rows.find((x) => x.label === "Spotify")?.priceUp).toEqual({ fromCents: 1_199, toCents: 1_299, date: "2026-11-28" });
    expect(weekPace(data.txs, data.accounts, "2026-12-18")).toMatchObject({ spentCents: 46_363, usualCents: 6_975 });
    expect(findAlerts(data, scenario.now).map((a) => a.type).sort()).toEqual(["large_charge", "possible_duplicate", "statement_due"]);
  });

  it("names accounts by institution, uses Plaid ids for transactions, and defaults settings", async () => {
    const data = await loadFinance(db, userId, scenario.now);
    expect(data.accounts.find((a) => a.mask === "1004")).toMatchObject({ institution: "American Express", type: "credit", limitCents: 300_000 });
    expect(data.txs.find((t) => t.id === `${userId}-flight`)).toMatchObject({ amountCents: 31_000, category: "TRAVEL" });
    expect(data.settings).toMatchObject({ bufferCents: 20_000, billsHorizonDays: 30, timeZone: "America/New_York" });
    expect(data.items.map((i) => i.institution).sort()).toEqual(["American Express", "Chase", "Fidelity"]);
  });

  it("uses my rule's category over the bank's (v_transactions)", async () => {
    await db.from("merchant_rules").insert({ user_id: userId, merchant_key: "skyward air", category: "GENERAL_SERVICES" });
    const data = await loadFinance(db, userId, scenario.now);
    expect(data.txs.find((t) => t.id === `${userId}-flight`)?.category).toBe("GENERAL_SERVICES");
    await db.from("merchant_rules").delete().eq("user_id", userId);
  });

  it("reads settings when I have a row, and leaves out revoked connections", async () => {
    await db.from("settings").insert({ user_id: userId, safe_to_spend_buffer: 150.5, time_zone: "America/Chicago", next_income_date: "2026-12-28" });
    await db.from("plaid_items").update({ status: "revoked" }).eq("user_id", userId).eq("institution_name", "Fidelity");
    const data = await loadFinance(db, userId, scenario.now);
    expect(data.settings).toMatchObject({ bufferCents: 15_050, timeZone: "America/Chicago", nextIncomeDate: "2026-12-28" });
    expect(data.accounts.some((a) => a.institution === "Fidelity")).toBe(false);
  });
});

describe("loadFinance paging", () => {
  it("returns every transaction past PostgREST's 1000-row page", async () => {
    const other = await createTestUser(db);
    try {
      const { accountIds } = await seedScenario(db, other, { ...scenario, txs: [], streams: [], liabilities: [] });
      const checking = accountIds.get("acct-checking")!;
      const rows = Array.from({ length: 1050 }, (_, i) => ({
        user_id: other,
        account_id: checking,
        plaid_transaction_id: `${other}-bulk-${i}`,
        pending: false,
        date: `2026-12-${String(1 + (i % 17)).padStart(2, "0")}`,
        amount: "1.00",
        name: "BULK",
      }));
      const { error } = await db.from("transactions").insert(rows);
      expect(error).toBeNull();
      const data = await loadFinance(db, other, scenario.now);
      expect(data.txs).toHaveLength(1050);
    } finally {
      await deleteTestUser(db, other);
    }
  });
});
