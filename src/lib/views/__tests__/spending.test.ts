import { describe, expect, it } from "vitest";
import { makeAccount, makeTx } from "@/test/factories";
import { buildMerchant, buildSpending } from "../spending";

const accounts = [makeAccount({ id: "acct-checking" })];
const spend = (date: string, dollars: number, category = "TRAVEL", o = {}) => makeTx({ date, amountCents: dollars * 100, category, merchantKey: "skyward air", merchantName: "Skyward Air", ...o });
const input = (o = {}) => ({
  txs: [spend("2026-09-10", 100), spend("2026-10-10", 100), spend("2026-11-10", 100), spend("2026-11-28", 60), spend("2026-12-05", 150), spend("2026-12-06", 40, "MEDICAL", { merchantKey: null, merchantName: null, name: "CHECK 12" })],
  accounts,
  aliases: new Map<string, string>(),
  month: "2026-12",
  today: "2026-12-18",
  firstMonth: "2026-08",
  historyStart: "2026-08-15",
  ...o,
});

describe("buildSpending", () => {
  it("leads with the month against usual by the same day", () => {
    const v = buildSpending(input());
    expect(v).toMatchObject({ title: "December 2026", spentCents: 19_000, prev: "2026-11", next: null });
    expect(v.compare).toBe("$90 more than usual by Dec 18");
    expect(buildSpending(input({ month: "2026-11" })).compare).toBe("$60 more than usual");
    expect(buildSpending(input({ month: "2026-10" })).compare).toBe("Comparisons start after two full months of history.");
  });

  it("says about the same within a dollar, and less when it's less", () => {
    const at = (dollars: number) => buildSpending(input({ txs: [spend("2026-10-10", 100), spend("2026-11-10", 100), spend("2026-09-10", 100), spend("2026-12-05", dollars)] })).compare;
    expect(at(100)).toBe("About the same as usual by Dec 18");
    expect(at(75)).toBe("$25 less than usual by Dec 18");
  });

  it("writes each category with its bar, its usual and the list it opens", () => {
    const [travel, medical] = buildSpending(input()).categories;
    expect(travel).toEqual({ group: "TRAVEL", label: "Travel", cents: 15_000, share: 1, note: "$50 more than usual", href: "/activity?cat=TRAVEL&range=this-month" });
    expect(medical).toMatchObject({ label: "Medical", note: "Usually nothing", share: 4_000 / 15_000 });
    expect(buildSpending(input({ month: "2026-11" })).categories[0].href).toBe("/activity?cat=TRAVEL&range=custom&from=2026-11-01&to=2026-11-30");
  });

  it("never draws a refund as a bar", () => {
    const v = buildSpending(input({ txs: [spend("2026-12-02", 50), spend("2026-12-03", -20, "MEDICAL")] }));
    expect(v.categories.map((c) => [c.label, c.cents, c.share])).toEqual([["Travel", 5_000, 1], ["Medical", -2_000, 0]]);
  });

  it("lists merchants under my name for them, linking the ones with a page", () => {
    const v = buildSpending(input({ aliases: new Map([["skyward air", "Flights home"]]) }));
    expect(v.merchants).toEqual([
      { key: "skyward air", label: "Flights home", cents: 15_000, note: "1 charge", href: "/spending/merchant?m=skyward+air" },
      { key: "CHECK 12", label: "CHECK 12", cents: 4_000, note: "1 charge", href: null },
    ]);
  });

  it("reads out the running total for any day, and stops the line at today", () => {
    const { points, restIndex, hasUsual, high } = buildSpending(input()).pace;
    expect(points).toHaveLength(31);
    expect(restIndex).toBe(17);
    expect(points[4]).toMatchObject({ label: "Dec 5", cents: 15_000, readout: "By Dec 5: $150 spent, usually $0" });
    expect(points[30]).toMatchObject({ cents: null, readout: "By Dec 31: usually $120" });
    expect(hasUsual).toBe(true);
    expect(high).toBeGreaterThanOrEqual(19_000);
  });

  it("trends the last 12 months it has, marking the ones only partly there", () => {
    const { months, groups } = buildSpending(input()).trend!;
    expect(months.map((m) => m.month)).toEqual(["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(months.map((m) => m.note)).toEqual(["history starts Aug 15", null, null, null, "so far"]);
    expect(groups).toEqual([{ group: "TRAVEL", label: "Travel" }, { group: "MEDICAL", label: "Medical" }]);
    expect(buildSpending(input({ firstMonth: "2024-07" })).trend!.months).toHaveLength(12);
    // One month isn't a trend.
    expect(buildSpending(input({ firstMonth: "2026-12" })).trend).toBeNull();
  });

  it("looking further back than a year, the trend ends at the month I'm on", () => {
    const { months } = buildSpending(input({ firstMonth: "2024-07", month: "2025-06" })).trend!;
    expect([months[0].month, months.at(-1)!.month]).toEqual(["2024-07", "2025-06"]);
  });
});

describe("buildMerchant", () => {
  it("sums a merchant's life in Vault and its last 12 months", () => {
    const rows = [spend("2025-06-01", 80), spend("2026-11-10", 100), spend("2026-12-05", 120)];
    const v = buildMerchant({ txs: rows, accounts, aliases: new Map(), merchantKey: "skyward air", today: "2026-12-18" })!;
    expect(v).toMatchObject({ name: "Skyward Air", totalCents: 30_000, count: 3, averageCents: 10_000, since: "Since Jun 1, 2025", last: "Dec 5, 2026", activityHref: "/activity?merchant=skyward+air" });
    expect(v.months).toHaveLength(12);
    expect(v.months.at(-1)).toMatchObject({ month: "2026-12", spentCents: 12_000, note: "so far" });
  });
});
