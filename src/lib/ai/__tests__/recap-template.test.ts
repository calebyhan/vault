import { describe, expect, it } from "vitest";
import { rankHighlights } from "@/lib/ai/highlights";
import { firstSentence, recapPushTitle, recapTemplate } from "@/lib/ai/recap-template";
import { numberProblem } from "@/lib/ai/recap-validate";
import { recapFacts, type RecapFacts } from "@/lib/finance/recap-facts";
import { collegeStudent } from "@/test/scenario";

const s = collegeStudent();
const week = (weekStart: string, aliases = new Map<string, string>()) =>
  recapFacts({ accounts: s.accounts, txs: s.txs, streams: s.streams, liabilities: s.liabilities, snapshots: [], aliases, historyStart: null, notes: [] }, weekStart);
const render = (f: RecapFacts) => recapTemplate(f, rankHighlights(f));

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
    byCategory: [],
    topMerchants: [],
    largest: null,
    subscriptions: { newStreams: [], priceChanges: [], wentQuiet: [], review: [] },
    income: { totalCents: 0, sources: [] },
    netWorthChange: null,
    comingUp: { bills: [], billsTotalCents: 0, cardDues: [] },
    notes: [],
    ...overrides,
  };
}

describe("recapTemplate on the scenario", () => {
  it("Dec 14", () => {
    expect(render(week("2026-12-14"))).toBe(
      "You spent $464 last week, 349% above your usual $103. " +
        "Travel came to $310, where a usual week has none. " +
        "Shopping came to $92, where a usual week has none. " +
        "Food and drink came to $62, 40% under its usual $103. " +
        "Your Amex payment is due Monday."
    );
  });

  it("Dec 7", () => {
    expect(render(week("2026-12-07"))).toBe(
      "You spent $103 last week, right at your usual $103. " +
        "$388 came in from Campus Dining Payroll on Friday. " +
        "Usual amounts are based on 7 weeks so far."
    );
  });

  it("Nov 30: bills are split out before comparing, and the sender is never named", () => {
    expect(render(week("2026-11-30"))).toBe(
      "You spent $158 last week, $55 of it on bills and subscriptions. " +
        "Everyday spending was $103, right at your usual $103. " +
        "Notion showed up as a new subscription: $10 on Saturday. " +
        "$300 came in from a Zelle transfer on Tuesday. " +
        "Usual amounts are based on 6 weeks so far."
    );
    expect(render(week("2026-11-30", new Map([["zelle from j doe", "Parents"]])))).toContain("$300 came in from Parents on Tuesday.");
  });

  it("Nov 23: subscription prices keep their cents", () => {
    expect(render(week("2026-11-23"))).toContain("Spotify went from $11.99 to $12.99.");
  });

  it("Oct 19: no comparison in the first week", () => {
    expect(render(week("2026-10-19"))).toBe(
      "You spent $103 last week. This is the first week of history, so there's nothing to compare with yet."
    );
  });
});

describe("recapTemplate sentences", () => {
  it("compares above and below", () => {
    expect(render(facts({ spentCents: 11_800, everydayCents: 11_800, vsBaseline: { deltaCents: 1_800, pct: 18 } }))).toBe(
      "You spent $118 last week, 18% above your usual $100."
    );
    expect(render(facts({ spentCents: 8_000, everydayCents: 8_000, vsBaseline: { deltaCents: -2_000, pct: -20 } }))).toBe(
      "You spent $80 last week, 20% below your usual $100. That's $20 less than a usual week."
    );
  });

  it("a category that went up against a typical amount", () => {
    const f = facts({ byCategory: [{ category: "FOOD_AND_DRINK", label: "Food and drink", cents: 15_600, baselineCents: 8_200, deltaCents: 7_400, pct: 90 }] });
    expect(render(f)).toContain("Food and drink came to $156 against a typical $82.");
  });

  it("a merchant spike", () => {
    const f = facts({ topMerchants: [{ merchant: "DoorDash", cents: 9_000, count: 5, usualCount: 1.5 }] });
    expect(render(f)).toContain("DoorDash charged 5 times for $90, against a usual 1.5 a week.");
  });

  it("an unusual charge", () => {
    const f = facts({ largest: { merchant: "Skyward Air", category: "TRAVEL", label: "Travel", cents: 30_001, date: "2026-12-09", categoryMedianCents: 10_000 } });
    expect(render(f)).toContain("Skyward Air's $300 charge on Wednesday stood out: a typical travel charge is $100.");
  });

  it("income from several sources", () => {
    const f = facts({
      income: {
        totalCents: 69_300,
        sources: [
          { source: "Campus Dining Payroll", cents: 38_800, date: "2026-12-11" },
          { source: "Parents", cents: 30_000, date: "2026-12-08" },
          { source: "a Venmo transfer", cents: 500, date: "2026-12-09" },
        ],
      },
    });
    expect(render(f)).toContain("$693 came in: $388 from Campus Dining Payroll, $300 from Parents and $5 from a Venmo transfer.");
  });

  it("bills ahead", () => {
    const bill = (cents: number) => ({ name: "Bill", cents, date: "2026-12-15" });
    expect(render(facts({ comingUp: { bills: [bill(1_000), bill(1_000), bill(1_000)], billsTotalCents: 3_000, cardDues: [] } }))).toContain(
      "Three bills ($30) are due this week."
    );
    expect(render(facts({ comingUp: { bills: [bill(15_001)], billsTotalCents: 15_001, cardDues: [] } }))).toContain("One bill ($150) is due this week.");
    const many = Array.from({ length: 12 }, () => bill(100));
    expect(render(facts({ comingUp: { bills: many, billsTotalCents: 1_200, cardDues: [] } }))).toContain("12 bills ($12) are due this week.");
  });

  it("several card payments", () => {
    const cardDues = [
      { card: "Amex", date: "2026-12-14" },
      { card: "Chase", date: "2026-12-18" },
    ];
    expect(render(facts({ comingUp: { bills: [], billsTotalCents: 0, cardDues } }))).toContain(
      "Card payments are due for Amex on Monday and Chase on Friday."
    );
  });

  it("notes come last", () => {
    expect(render(facts({ notes: ["Amex hasn't synced since Thursday."] }))).toBe(
      "You spent $100 last week, right at your usual $100. Amex hasn't synced since Thursday."
    );
  });
});

describe("the template and the facts agree", () => {
  it("every number in every scenario week's template is in its facts", () => {
    for (let d = 0; d < 63; d += 7) {
      const monday = new Date(Date.UTC(2026, 9, 19 + d)).toISOString().slice(0, 10);
      const f = week(monday);
      expect([monday, numberProblem(render(f), f)]).toEqual([monday, null]);
    }
  });
});

describe("push", () => {
  it("titles the recap with the headline number", () => {
    expect(recapPushTitle(week("2026-12-14"))).toBe("Last week: $464 spent, 349% above usual");
    expect(recapPushTitle(facts({ spentCents: 8_000, vsBaseline: { deltaCents: -2_000, pct: -20 } }))).toBe("Last week: $80 spent, 20% below usual");
    expect(recapPushTitle(week("2026-12-07"))).toBe("Last week: $103 spent, right at usual");
    expect(recapPushTitle(week("2026-10-19"))).toBe("Last week: $103 spent");
  });

  it("uses the first sentence as the body", () => {
    expect(firstSentence("You spent $464 last week. Travel came to $310.")).toBe("You spent $464 last week.");
    expect(firstSentence("Spotify went from $11.99 to $12.99. Then more.")).toBe("Spotify went from $11.99 to $12.99.");
    expect(firstSentence("No full stop")).toBe("No full stop");
  });
});
