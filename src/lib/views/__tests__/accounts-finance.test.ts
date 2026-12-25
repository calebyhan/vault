import { describe, expect, it } from "vitest";
import type { FinanceData } from "@/lib/queries/finance";
import { collegeStudent, IDS } from "@/test/scenario";
import { buildAccountsFinance } from "../accounts-finance";

const s = collegeStudent();
const data = (overrides: Partial<FinanceData> = {}): FinanceData => ({
  ...s,
  items: [],
  quietHours: { start: "22:00", end: "08:00", timeZone: "America/New_York" },
  ...overrides,
});

describe("Accounts: net worth", () => {
  it("adds all cash and investments, minus what the cards owe with pending included", () => {
    const view = buildAccountsFinance(data(), [], s.now);
    expect(view.netWorth).toEqual({
      headline: "$6,776",
      rows: [
        { label: "Cash", cents: 214_055 },
        { label: "Investments", cents: 525_800 },
        { label: "Owed on cards", cents: -62_255 },
      ],
      change: "History starts after the first daily snapshot.",
    });
  });

  it("says up or down since the snapshot 30 days back, or when history starts", () => {
    const snap = (date: string, checking: number) => [{ accountId: IDS.checking, date, currentCents: checking, availableCents: checking }];
    expect(buildAccountsFinance(data(), snap("2026-11-18", 653_600), s.now).netWorth.change).toBe("Up $240 since Nov 18");
    expect(buildAccountsFinance(data(), snap("2026-11-18", 700_000), s.now).netWorth.change).toBe("Down $224 since Nov 18");
    expect(buildAccountsFinance(data(), snap("2026-11-18", 677_600), s.now).netWorth.change).toBe("No change since Nov 18");
    expect(buildAccountsFinance(data(), snap("2026-12-01", 1), s.now).netWorth.change).toBe("History starts Dec 1");
  });

  it("draws net worth over time once there's a month of it, ending at the number above it", () => {
    const daily = (count: number) =>
      Array.from({ length: count }, (_, i) => {
        const date = new Date(Date.UTC(2026, 11, 17 - i)).toISOString().slice(0, 10);
        return { accountId: IDS.checking, date, currentCents: 600_000, availableCents: 600_000 };
      });
    expect(buildAccountsFinance(data(), daily(29), s.now).history).toBeNull();
    const history = buildAccountsFinance(data(), daily(30), s.now).history!;
    expect(history.points).toHaveLength(31);
    expect(history.points[0]).toMatchObject({ x: 0, label: "Nov 18", cents: 600_000, readout: "Nov 18: $6,000" });
    expect(history.points.at(-1)).toMatchObject({ x: 1, label: "Dec 18", cents: 677_600, readout: "Dec 18: $6,776" });
    expect(history.restIndex).toBe(30);
  });

  it("shows loans only when there are any", () => {
    const accounts = [...s.accounts, { ...s.accounts[0], id: "loan", type: "loan" as const, currentCents: 100_000, isSpendingCash: false }];
    expect(buildAccountsFinance(data({ accounts }), [], s.now).netWorth.rows.at(-1)).toEqual({ label: "Loans", cents: -100_000 });
  });
});

describe("Accounts: cards", () => {
  const cards = buildAccountsFinance(data(), [], s.now).cards;

  it("shows what each card owes with pending charges, matching Home's owed on cards", () => {
    expect(cards.get(IDS.amex)?.owedCents).toBe(53_615);
    expect(cards.get(IDS.freedom)?.owedCents).toBe(8_640);
  });

  it("gives utilization against the limit and the statement state in words", () => {
    expect(cards.get(IDS.amex)).toMatchObject({ utilizationPct: 18, thresholdPct: 30, warn: false, statement: "$486.20 due Dec 21", overdue: false });
    expect(cards.get(IDS.freedom)).toMatchObject({ utilizationPct: 3, statement: "Statement paid Dec 3" });
  });

  it("says Overdue, and nothing when Plaid has no liabilities for a card", () => {
    const liabilities = s.liabilities.map((l) => (l.accountId === IDS.amex ? { ...l, isOverdue: true } : l)).filter((l) => l.accountId === IDS.amex);
    const view = buildAccountsFinance(data({ liabilities }), [], s.now).cards;
    expect(view.get(IDS.amex)).toMatchObject({ statement: "Overdue", overdue: true });
    expect(view.get(IDS.freedom)).toMatchObject({ statement: null, utilizationPct: 3 });
  });
});
