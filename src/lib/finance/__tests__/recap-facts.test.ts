import { describe, expect, it } from "vitest";
import { personToPersonService, recapFacts, sourceName, type RecapInput } from "@/lib/finance/recap-facts";
import type { FinStream } from "@/lib/finance/types";
import { makeAccount, makeStream, makeTx } from "@/test/factories";
import { collegeStudent, IDS } from "@/test/scenario";

// Expected numbers are worked out by hand from the college-student scenario (src/test/scenario.ts).
// Every scenario week repeats DoorDash 23.40 + Chipotle 14.85 + DoorDash 18.75 + Trader Joe's 46.30
// = 103.30, Mon Oct 19 through Sun Dec 13.

function input(overrides: Partial<RecapInput> = {}): RecapInput {
  const s = collegeStudent();
  return {
    accounts: s.accounts,
    txs: s.txs,
    streams: s.streams,
    liabilities: s.liabilities,
    snapshots: [],
    aliases: new Map(),
    historyStart: null,
    notes: [],
    ...overrides,
  };
}

describe("recapFacts: the week of Dec 14 (flight and textbooks)", () => {
  const facts = recapFacts(input(), "2026-12-14");

  it("spans Monday to Sunday", () => {
    expect(facts.weekStart).toBe("2026-12-14");
    expect(facts.weekEnd).toBe("2026-12-20");
  });

  it("totals spending, pending included: 23.40 + 14.85 + 23.40 pending + 310 + 45.99 × 2", () => {
    expect(facts.spentCents).toBe(46_363);
  });

  it("averages everyday spending over 8 earlier weeks; bills and subscriptions are left out", () => {
    expect(facts.baselineWeeks).toBe(8);
    expect(facts.baselineCents).toBe(10_330); // (8 × 103.30 + 25.99 − 25.99 refunded) / 8
    expect(facts.recurringCents).toBe(0);
    expect(facts.everydayCents).toBe(46_363);
    expect(facts.vsBaseline).toEqual({ deltaCents: 36_033, pct: 349 });
  });

  it("compares each category's everyday spending with its own weekly average (the phone bill, Spotify and Notion aren't categories here)", () => {
    expect(facts.byCategory).toEqual([
      { category: "TRAVEL", label: "Travel", cents: 31_000, baselineCents: 0, deltaCents: 31_000, pct: null },
      { category: "GENERAL_MERCHANDISE", label: "Shopping", cents: 9_198, baselineCents: 0, deltaCents: 9_198, pct: null },
      { category: "FOOD_AND_DRINK", label: "Food and drink", cents: 6_165, baselineCents: 10_330, deltaCents: -4_165, pct: -40 },
    ]);
  });

  it("lists the top merchants with how often each usually charges", () => {
    expect(facts.topMerchants).toEqual([
      { merchant: "Skyward Air", cents: 31_000, count: 1, usualCount: 0 },
      { merchant: "Campus Bookstore", cents: 9_198, count: 2, usualCount: 0 },
      { merchant: "DoorDash", cents: 4_680, count: 2, usualCount: 2 },
      { merchant: "Chipotle", cents: 1_485, count: 1, usualCount: 1 },
    ]);
  });

  it("names the largest charge; no travel history means no median", () => {
    expect(facts.largest).toEqual({
      merchant: "Skyward Air",
      category: "TRAVEL",
      label: "Travel",
      cents: 31_000,
      date: "2026-12-16",
      categoryMedianCents: null,
    });
  });

  it("has no subscription changes, income or net worth snapshots", () => {
    expect(facts.subscriptions).toEqual({ newStreams: [], priceChanges: [], wentQuiet: [], review: [] });
    expect(facts.income).toEqual({ totalCents: 0, sources: [] });
    expect(facts.netWorthChange).toBeNull();
  });

  it("looks ahead to the week after: no bills, Amex's statement due Monday; Freedom is already paid", () => {
    expect(facts.comingUp).toEqual({ bills: [], billsTotalCents: 0, cardDues: [{ card: "Amex", date: "2026-12-21" }] });
  });

  it("has nothing to note with a full baseline", () => {
    expect(facts.notes).toEqual([]);
  });
});

describe("recapFacts: other weeks of the scenario", () => {
  it("Dec 7: 7 weeks of history, payroll counts as income", () => {
    const facts = recapFacts(input(), "2026-12-07");
    expect(facts.spentCents).toBe(10_330);
    expect(facts.baselineWeeks).toBe(7);
    expect(facts.baselineCents).toBe(10_330);
    expect(facts.vsBaseline).toEqual({ deltaCents: 0, pct: 0 });
    expect(facts.income).toEqual({
      totalCents: 38_800,
      sources: [{ source: "Campus Dining Payroll", cents: 38_800, date: "2026-12-11" }],
    });
    expect(facts.notes).toEqual(["Usual amounts are based on 7 weeks so far."]);
  });

  it("Nov 30: Notion is a new subscription, and money from a person is never named", () => {
    const facts = recapFacts(input(), "2026-11-30");
    expect(facts.subscriptions.newStreams).toEqual([{ name: "Notion", cents: 1_000, date: "2026-12-05" }]);
    expect(facts.spentCents).toBe(15_830); // 103.30 + phone 45 + Notion 10
    expect(facts.recurringCents).toBe(5_500);
    expect(facts.everydayCents).toBe(10_330);
    expect(facts.byCategory.map((c) => c.category)).toEqual(["FOOD_AND_DRINK"]); // the headphones and their refund net to zero
    expect(facts.income.sources).toEqual([{ source: "a Zelle transfer", cents: 30_000, date: "2026-12-01" }]);
    expect(JSON.stringify(facts)).not.toMatch(/DOE/i);
  });

  it("uses my alias for a person-to-person source", () => {
    const facts = recapFacts(input({ aliases: new Map([["zelle from j doe", "Parents"]]) }), "2026-11-30");
    expect(facts.income.sources).toEqual([{ source: "Parents", cents: 30_000, date: "2026-12-01" }]);
  });

  it("Nov 23: Spotify's price went from 11.99 to 12.99", () => {
    const facts = recapFacts(input(), "2026-11-23");
    expect(facts.subscriptions.priceChanges).toEqual([{ name: "Spotify", fromCents: 1_199, toCents: 1_299, date: "2026-11-28" }]);
  });

  it("Oct 26: the gym went quiet that week (no charge for over 1.5 months since Sep 15)", () => {
    const facts = recapFacts(input(), "2026-10-26");
    expect(facts.subscriptions.wentQuiet).toEqual([{ name: "Iron Gym", lastDate: "2026-09-15" }]);
    expect(recapFacts(input(), "2026-11-02").subscriptions.wentQuiet).toEqual([]);
  });

  it("Nov 16: a refund week nets the refund out of spending and leaves it out of top merchants", () => {
    const facts = recapFacts(input(), "2026-11-16");
    expect(facts.spentCents).toBe(7_731); // 103.30 − 25.99
    expect(facts.byCategory.find((c) => c.category === "GENERAL_MERCHANDISE")?.cents).toBe(-2_599);
    expect(facts.topMerchants.map((m) => m.merchant)).not.toContain("Amazon");
    expect(facts.largest?.merchant).toBe("Trader Joe's");
  });

  it("Oct 19: the first week has no baseline to compare with", () => {
    const facts = recapFacts(input(), "2026-10-19");
    expect(facts.baselineWeeks).toBe(0);
    expect(facts.baselineCents).toBeNull();
    expect(facts.vsBaseline).toBeNull();
    expect(facts.byCategory[0]).toMatchObject({ category: "FOOD_AND_DRINK", cents: 10_330, baselineCents: null, deltaCents: null, pct: null });
    expect(facts.notes).toEqual(["This is the first week of history, so there's nothing to compare with yet."]);
  });

  it("one earlier week: a baseline, but no comparison", () => {
    const facts = recapFacts(input(), "2026-10-26");
    expect(facts.baselineWeeks).toBe(1);
    expect(facts.baselineCents).toBe(10_330);
    expect(facts.vsBaseline).toBeNull();
    expect(facts.notes).toEqual(["Usual amounts are based on 1 week so far."]);
  });

  it("uses historyStart over the loaded rows, so a query window doesn't shrink the baseline", () => {
    expect(recapFacts(input({ historyStart: "2026-01-01" }), "2026-12-07").baselineWeeks).toBe(8);
  });

  it("passes eligibility notes through after its own", () => {
    const facts = recapFacts(input({ notes: ["Amex hasn't synced since Thursday."] }), "2026-12-07");
    expect(facts.notes).toEqual(["Usual amounts are based on 7 weeks so far.", "Amex hasn't synced since Thursday."]);
  });

  it("refuses a week that doesn't start on Monday", () => {
    expect(() => recapFacts(input(), "2026-12-15")).toThrow(/Monday/);
  });
});

describe("recapFacts: details", () => {
  it("lists streams marked for review, by their last charge", () => {
    const s = collegeStudent();
    const streams = s.streams.map((st) => (st.id === IDS.notion ? { ...st, userStatus: "review" as const } : st));
    expect(recapFacts(input({ streams }), "2026-12-14").subscriptions.review).toEqual([{ name: "Notion", cents: 1_000 }]);
  });

  it("finds the median of the largest charge's category over the baseline weeks (needs 5 charges)", () => {
    const facts = recapFacts(input(), "2026-12-07");
    // Trader Joe's 46.30 is the largest; food has 28 earlier charges: 7 × (23.40, 14.85, 18.75, 46.30).
    expect(facts.largest).toMatchObject({ merchant: "Trader Joe's", cents: 4_630, categoryMedianCents: 2_108 }); // (18.75 + 23.40) / 2
  });

  it("splits the net worth change into cash and credit vs investments, Sunday to Sunday", () => {
    const s = collegeStudent();
    const snap = (accountId: string, date: string, currentCents: number, availableCents: number | null = null) => ({ accountId, date, currentCents, availableCents });
    const snapshots = [
      snap(IDS.checking, "2026-12-13", 150_000, 149_000),
      snap(IDS.amex, "2026-12-13", 40_000),
      snap(IDS.brokerage, "2026-12-13", 500_000),
      snap(IDS.checking, "2026-12-20", 160_000, 158_000),
      snap(IDS.amex, "2026-12-20", 80_000),
      snap(IDS.brokerage, "2026-12-20", 525_800),
      // Linked mid-week: only on one side, so it's left out of both.
      snap(IDS.savings, "2026-12-20", 23_643, 23_643),
    ];
    expect(recapFacts(input({ accounts: s.accounts, snapshots }), "2026-12-14").netWorthChange).toEqual({
      fromDate: "2026-12-13",
      toDate: "2026-12-20",
      cashCreditCents: -31_000, // (158,000 − 80,000) − (149,000 − 40,000)
      investmentsCents: 25_800,
    });
  });

  it("lists bills due in the week after, with their total", () => {
    const s = collegeStudent();
    const streams = [
      ...s.streams,
      makeStream({ id: "st-a", merchantName: "Hulu", lastCents: 1_899, predictedNextDate: "2026-12-22" }),
      makeStream({ id: "st-b", merchantName: "Rent", lastCents: 90_000, predictedNextDate: "2026-12-27", pfcPrimary: "RENT_AND_UTILITIES" }),
      makeStream({ id: "st-c", merchantName: "Later", lastCents: 500, predictedNextDate: "2026-12-28" }),
    ];
    expect(recapFacts(input({ streams }), "2026-12-14").comingUp.bills).toEqual([
      { name: "Hulu", cents: 1_899, date: "2026-12-22" },
      { name: "Rent", cents: 90_000, date: "2026-12-27" },
    ]);
    expect(recapFacts(input({ streams }), "2026-12-14").comingUp.billsTotalCents).toBe(91_899);
  });

  it("caps top merchants at 5", () => {
    const acct = makeAccount({ id: "a1", type: "credit" });
    const txs = ["A", "B", "C", "D", "E", "F"].map((m, i) =>
      makeTx({ accountId: "a1", date: "2026-12-15", amountCents: 1_000 * (i + 1), merchantName: m, merchantKey: m.toLowerCase(), category: "FOOD_AND_DRINK" })
    );
    const facts = recapFacts(input({ accounts: [acct], txs, streams: [], liabilities: [] }), "2026-12-14");
    expect(facts.topMerchants.map((m) => m.merchant)).toEqual(["F", "E", "D", "C", "B"]);
  });
});

describe("sourceName", () => {
  const tx = (o: Parameters<typeof makeTx>[0]) => makeTx(o);
  it("prefers my alias, then the merchant, then a tidied name", () => {
    expect(sourceName(tx({ merchantKey: "k", merchantName: "Shop" }), new Map([["k", "Mine"]]))).toBe("Mine");
    expect(sourceName(tx({ merchantName: "Shop" }), new Map())).toBe("Shop");
    expect(sourceName(tx({ merchantName: null, name: "CAMPUS DINING PAYROLL" }), new Map())).toBe("Campus Dining Payroll");
    expect(sourceName(tx({ merchantName: null, name: null, merchantKey: null }), new Map())).toBe("Unknown");
  });

  it("never names the person behind a person-to-person payment", () => {
    expect(sourceName(tx({ merchantName: "Venmo", name: "VENMO FROM A SMITH" }), new Map())).toBe("a Venmo transfer");
    expect(sourceName(tx({ merchantName: null, name: "CASH APP*B JONES" }), new Map())).toBe("a Cash App transfer");
    expect(sourceName(tx({ merchantName: "PayPal", name: "PAYPAL *C LEE" }), new Map())).toBe("a PayPal transfer");
  });
});

describe("recurring payments to people", () => {
  // Plaid can file a Zelle rent payment as rent, not a transfer, which makes it a bill.
  const rent: FinStream = {
    id: "rent", accountId: null, direction: "outflow", merchantName: null, description: "ZELLE TO JOHN DOE", frequency: "MONTHLY", averageCents: 90000,
    lastCents: 90000, lastDate: "2026-11-23", predictedNextDate: "2026-12-23", isActive: true, pfcPrimary: "RENT_AND_UTILITIES", transactionIds: [], userStatus: "review",
  };
  const facts = (aliases = new Map<string, string>()) => recapFacts({ ...input(), streams: [rent], aliases }, "2026-12-14");

  it("never names the person in bills or subscriptions", () => {
    expect(facts().comingUp.bills).toEqual([{ name: "a Zelle transfer", cents: 90000, date: "2026-12-23" }]);
    expect(facts().subscriptions.review).toEqual([{ name: "a Zelle transfer", cents: 90000 }]);
    expect(JSON.stringify(facts())).not.toMatch(/john doe/i);
  });

  it("uses my alias when there is one", () => {
    expect(facts(new Map([["zelle to john doe", "Landlord"]])).comingUp.bills[0].name).toBe("Landlord");
  });
});

describe("personToPersonService", () => {
  it.each([
    ["Apple Cash JOHN DOE", "Apple Cash"],
    ["WIRE TO JOHN DOE", "wire"],
    ["Wire Transfer 123", "wire"],
    ["PP*JOHN DOE", "PayPal"],
  ])("knows %s", (text, service) => expect(personToPersonService(text)).toBe(service));

  it.each(["Verizon Wireless", "Wirecutter", "Shopp Mart", "Apple Store"])("leaves %s alone", (text) => expect(personToPersonService(text)).toBeNull());

  it("reads naturally in a recap", () => {
    expect(sourceName(makeTx({ merchantName: null, name: "APPLE CASH JOHN DOE" }), new Map())).toBe("an Apple Cash transfer");
    expect(sourceName(makeTx({ merchantName: null, name: "WIRE FROM JOHN DOE" }), new Map())).toBe("a wire transfer");
  });
});
