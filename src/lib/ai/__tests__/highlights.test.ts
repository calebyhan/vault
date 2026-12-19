import { describe, expect, it } from "vitest";
import { rankHighlights } from "@/lib/ai/highlights";
import { recapFacts, type RecapFacts } from "@/lib/finance/recap-facts";
import { collegeStudent } from "@/test/scenario";

const s = collegeStudent();
const scenarioWeek = (weekStart: string) =>
  recapFacts(
    { accounts: s.accounts, txs: s.txs, streams: s.streams, liabilities: s.liabilities, snapshots: [], aliases: new Map(), historyStart: null, notes: [] },
    weekStart
  );

/** A quiet, fully-baselined week where nothing qualifies; each test adds one thing. */
function facts(overrides: Partial<RecapFacts> = {}): RecapFacts {
  return {
    weekStart: "2026-12-07",
    weekEnd: "2026-12-13",
    spentCents: 10_000,
    recurringCents: 0,
    everydayCents: 10_000,
    baselineWeeks: 8,
    baselineCents: 10_000,
    vsBaseline: { deltaCents: 0, pct: 0 },
    byCategory: [{ category: "FOOD_AND_DRINK", label: "Food and drink", cents: 10_000, baselineCents: 10_000, deltaCents: 0, pct: 0 }],
    topMerchants: [{ merchant: "DoorDash", cents: 4_000, count: 2, usualCount: 2 }],
    largest: { merchant: "DoorDash", category: "FOOD_AND_DRINK", label: "Food and drink", cents: 2_000, date: "2026-12-08", categoryMedianCents: 2_000 },
    subscriptions: { newStreams: [], priceChanges: [], wentQuiet: [], review: [] },
    income: { totalCents: 0, sources: [] },
    netWorthChange: null,
    comingUp: { bills: [], billsTotalCents: 0, cardDues: [] },
    notes: [],
    ...overrides,
  };
}

const kinds = (f: RecapFacts) => rankHighlights(f).map((h) => h.kind);

describe("rankHighlights on the scenario", () => {
  it("Dec 14: three category swings, biggest change first (no travel history, so the flight isn't 'unusual')", () => {
    expect(rankHighlights(scenarioWeek("2026-12-14"))).toEqual([
      { kind: "category_swing", category: "TRAVEL", label: "Travel", cents: 31_000, baselineCents: 0, deltaCents: 31_000, pct: null },
      { kind: "category_swing", category: "GENERAL_MERCHANDISE", label: "Shopping", cents: 9_198, baselineCents: 0, deltaCents: 9_198, pct: null },
      { kind: "category_swing", category: "FOOD_AND_DRINK", label: "Food and drink", cents: 6_165, baselineCents: 10_330, deltaCents: -4_165, pct: -40 },
    ]);
  });

  it("Nov 30: a new subscription leads, then the money that came in", () => {
    expect(rankHighlights(scenarioWeek("2026-11-30"))).toEqual([
      { kind: "new_subscription", name: "Notion", cents: 1_000, date: "2026-12-05" },
      { kind: "income", totalCents: 30_000, sources: [{ source: "a Zelle transfer", cents: 30_000, date: "2026-12-01" }] },
    ]);
  });

  it("Nov 23: a price increase leads", () => {
    expect(rankHighlights(scenarioWeek("2026-11-23"))[0]).toEqual({ kind: "price_increase", name: "Spotify", fromCents: 1_199, toCents: 1_299, date: "2026-11-28" });
  });

  it("Dec 7: only income stands out", () => {
    expect(kinds(scenarioWeek("2026-12-07"))).toEqual(["income"]);
  });
});

describe("rankHighlights thresholds", () => {
  it("returns nothing for an ordinary week", () => {
    expect(rankHighlights(facts())).toEqual([]);
  });

  const swing = (cents: number, baselineCents: number) =>
    facts({ byCategory: [{ category: "TRAVEL", label: "Travel", cents, baselineCents, deltaCents: cents - baselineCents, pct: baselineCents ? Math.round(((cents - baselineCents) / baselineCents) * 100) : null }] });

  it("a category swing needs $25 and 30%, in either direction", () => {
    expect(kinds(swing(12_500, 10_000))).toEqual([]); // $25 but 25%
    expect(kinds(swing(13_000, 10_000))).toEqual(["category_swing"]); // $30 and 30%
    expect(kinds(swing(7_000, 10_000))).toEqual(["category_swing"]); // down $30, 30%
    expect(kinds(swing(3_400, 1_000))).toEqual([]); // $24, 240%
    expect(kinds(swing(2_500, 0))).toEqual(["category_swing"]); // $25 from nothing
  });

  const spike = (count: number, usualCount: number | null) => facts({ topMerchants: [{ merchant: "DoorDash", cents: 9_000, count, usualCount }] });

  it("a merchant spike needs 3 charges and twice the usual count", () => {
    expect(kinds(spike(3, 1.5))).toEqual(["merchant_spike"]);
    expect(kinds(spike(5, 3))).toEqual([]);
    expect(kinds(spike(2, 0))).toEqual([]);
    expect(rankHighlights(spike(5, 1.5))[0]).toEqual({ kind: "merchant_spike", merchant: "DoorDash", cents: 9_000, count: 5, usualCount: 1.5 });
  });

  it("an unusual charge is over 3× its category's median, and takes the place of that category's swing", () => {
    const big = (cents: number) =>
      facts({
        largest: { merchant: "Skyward Air", category: "TRAVEL", label: "Travel", cents, date: "2026-12-09", categoryMedianCents: 10_000 },
        byCategory: [{ category: "TRAVEL", label: "Travel", cents, baselineCents: 10_000, deltaCents: cents - 10_000, pct: (cents - 10_000) / 100 }],
      });
    expect(kinds(big(30_000))).toEqual(["category_swing"]);
    expect(rankHighlights(big(30_001))).toEqual([
      { kind: "large_charge", merchant: "Skyward Air", label: "Travel", cents: 30_001, date: "2026-12-09", categoryMedianCents: 10_000 },
    ]);
  });

  it("a quiet week is at least 20% under the baseline", () => {
    expect(kinds(facts({ spentCents: 8_100, vsBaseline: { deltaCents: -1_900, pct: -19 } }))).toEqual([]);
    expect(rankHighlights(facts({ spentCents: 8_000, vsBaseline: { deltaCents: -2_000, pct: -20 } }))).toEqual([
      { kind: "quiet_week", deltaCents: -2_000, pct: -20, baselineCents: 10_000 },
    ]);
  });

  it("bills ahead cluster at 3 bills or over $150", () => {
    const bill = (cents: number, date: string) => ({ name: "Bill", cents, date });
    const ahead = (bills: { name: string; cents: number; date: string }[]) =>
      facts({ comingUp: { bills, billsTotalCents: bills.reduce((t, b) => t + b.cents, 0), cardDues: [] } });
    expect(kinds(ahead([bill(1_000, "2026-12-15"), bill(1_000, "2026-12-16")]))).toEqual([]);
    expect(kinds(ahead([bill(1_000, "2026-12-15"), bill(1_000, "2026-12-16"), bill(1_000, "2026-12-17")]))).toEqual(["bill_cluster"]);
    expect(kinds(ahead([bill(15_000, "2026-12-15")]))).toEqual([]);
    expect(rankHighlights(ahead([bill(15_001, "2026-12-15")]))).toEqual([{ kind: "bill_cluster", count: 1, totalCents: 15_001 }]);
  });

  it("comparisons wait for 2 weeks of history", () => {
    const early = { baselineWeeks: 1, vsBaseline: null, topMerchants: [{ merchant: "DoorDash", cents: 9_000, count: 5, usualCount: 0 }] };
    expect(kinds(facts({ ...early, byCategory: [{ category: "TRAVEL", label: "Travel", cents: 31_000, baselineCents: 0, deltaCents: 31_000, pct: null }] }))).toEqual([]);
  });
});

describe("rankHighlights ordering", () => {
  it("keeps the top 3: subscription changes always first, then the biggest dollar effect", () => {
    const f = facts({
      subscriptions: {
        newStreams: [{ name: "Hulu", cents: 1_899, date: "2026-12-09" }],
        priceChanges: [{ name: "Spotify", fromCents: 1_199, toCents: 1_299, date: "2026-12-08" }],
        wentQuiet: [],
        review: [],
      },
      income: { totalCents: 30_000, sources: [{ source: "Parents", cents: 30_000, date: "2026-12-08" }] },
      byCategory: [{ category: "TRAVEL", label: "Travel", cents: 50_000, baselineCents: 0, deltaCents: 50_000, pct: null }],
    });
    expect(kinds(f)).toEqual(["price_increase", "new_subscription", "category_swing"]);
  });

  it("breaks dollar ties by kind: a swing before income", () => {
    const f = facts({
      income: { totalCents: 5_000, sources: [{ source: "Parents", cents: 5_000, date: "2026-12-08" }] },
      byCategory: [{ category: "TRAVEL", label: "Travel", cents: 5_000, baselineCents: 0, deltaCents: 5_000, pct: null }],
    });
    expect(kinds(f)).toEqual(["category_swing", "income"]);
  });
});
