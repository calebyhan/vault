import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseActivityParams } from "@/lib/activity/params";
import { createTestUser, deleteTestUser, localAdmin } from "@/test/db";
import { makeTx } from "@/test/factories";
import { collegeStudent, IDS } from "@/test/scenario";
import { seedScenario } from "@/test/seed-scenario";
import { getActivityPage } from "../activity";
import { getRecurringView } from "../recurring";
import { getMerchantView, getSpendingView } from "../spending";

// Layer 3: Spending on the seeded scenario, plus one charge bought in November that posted in
// December. What matters most here is that the tabs agree with each other.

let db: SupabaseClient;
let userId: string;
const base = collegeStudent();
const late = makeTx({ id: "late", accountId: IDS.amex, date: "2026-12-02", authorizedDate: "2026-11-30", amountCents: 6_100, name: "LATE POSTER", merchantName: "Late Poster", merchantKey: "late poster", category: "TRANSPORTATION" });
const bare = makeTx({ id: "bare", accountId: IDS.amex, date: "2026-12-04", amountCents: 1_200, name: "MYSTERY", merchantName: null, merchantKey: "mystery", category: null });
const scenario = { ...base, txs: [...base.txs, late, bare] };
const now = scenario.now;

/** What Activity says for a link: its summary line's dollars, in cents. */
async function activityTotal(href: string): Promise<number> {
  const params = Object.fromEntries(new URL(href, "http://vault.test").searchParams);
  const page = await getActivityPage(db, userId, parseActivityParams(params), null, now);
  return Math.round(Number(/^\$([\d,]+\.\d\d) spent/.exec(page.summary!.text)![1].replaceAll(",", "")) * 100);
}

beforeAll(async () => {
  db = localAdmin();
  userId = await createTestUser(db);
  await seedScenario(db, userId, scenario);
});

afterAll(async () => {
  if (userId) await deleteTestUser(db, userId);
});

describe("getSpendingView", () => {
  it("opens on this month, and steps back only as far as there is history", async () => {
    const december = (await getSpendingView(db, userId, null, now))!;
    expect(december).toMatchObject({ month: "2026-12", prev: "2026-11", next: null, spentCents: 72_523 + 1_200 });
    const october = (await getSpendingView(db, userId, "2026-10", now))!;
    expect(october).toMatchObject({ month: "2026-10", prev: null, next: "2026-11" });
    // A month outside the history falls back to the nearest one there is.
    expect((await getSpendingView(db, userId, "2030-01", now))!.month).toBe("2026-12");
    expect((await getSpendingView(db, userId, "1999-01", now))!.month).toBe("2026-10");
  });

  it.each(["2026-12", "2026-11"])("every category in %s adds up to the Activity list it opens", async (month) => {
    const view = (await getSpendingView(db, userId, month, now))!;
    expect(view.categories.map((c) => c.label)).toEqual(expect.arrayContaining(["Groceries", "Restaurants and other food"]));
    for (const row of view.categories) expect([row.label, await activityTotal(row.href)]).toEqual([row.label, row.cents]);
    expect(await activityTotal(view.activityHref)).toBe(view.spentCents);
    expect(view.categories.reduce((total, c) => total + c.cents, 0)).toBe(view.spentCents);
  });

  it("puts a charge in the month it was made, as Recurring does", async () => {
    const november = (await getSpendingView(db, userId, "2026-11", now))!;
    expect(november.categories.find((c) => c.label === "Transportation")?.cents).toBe(6_100);
    const recurring = await getRecurringView(db, userId, now);
    for (const m of recurring.income) {
      const trend = november.trend!.months.find((t) => t.month === m.month)!;
      expect([m.month, trend.spentCents, trend.incomeCents]).toEqual([m.month, m.spendingCents, m.incomeCents]);
    }
  });

  it("leaves out a revoked connection, and is null with no accounts", async () => {
    const other = await createTestUser(db);
    try {
      expect(await getSpendingView(db, other, null, now)).toBeNull();
    } finally {
      await deleteTestUser(db, other);
    }
  });
});

describe("getMerchantView", () => {
  it("adds up one merchant, matching its Activity list", async () => {
    const view = (await getMerchantView(db, userId, "doordash", now))!;
    expect(view).toMatchObject({ name: "DoorDash", count: 18 });
    expect(await activityTotal(view.activityHref)).toBe(view.totalCents);
  });

  it("is null for a merchant I've never paid", async () => {
    expect(await getMerchantView(db, userId, "nobody", now)).toBeNull();
    expect(await getMerchantView(db, userId, "campus dining payroll", now)).toBeNull();
  });
});
