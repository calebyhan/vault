import { describe, expect, it } from "vitest";
import { makeAccount, makeLiability } from "@/test/factories";
import { collegeStudent, IDS } from "@/test/scenario";
import { cardStatus, netWorth, netWorthChange, netWorthHistory } from "../net-worth";

const s = collegeStudent();
const today = "2026-12-18";

describe("net worth", () => {
  it("is all cash plus investments minus what the cards owe (pending included)", () => {
    expect(netWorth(s.accounts, s.txs)).toEqual({
      cashCents: 190_412 + 23_643,
      investmentsCents: 525_800,
      owedCents: 53_615 + 8_640,
      loansCents: 0,
      netCents: 190_412 + 23_643 + 525_800 - 62_255,
    });
  });

  it("leaves hidden accounts out and subtracts loans", () => {
    const accounts = [
      makeAccount({ id: "a", currentCents: 10_000, availableCents: 9_000 }),
      makeAccount({ id: "h", currentCents: 50_000, availableCents: 50_000, hidden: true }),
      makeAccount({ id: "l", type: "loan", currentCents: 4_000 }),
    ];
    expect(netWorth(accounts, [])).toMatchObject({ cashCents: 9_000, loansCents: 4_000, netCents: 5_000 });
  });

  it("compares with the snapshot 30 days back, or says when history starts", () => {
    const snaps = [
      { accountId: IDS.checking, date: "2026-11-18", currentCents: 150_000, availableCents: 150_000 },
      { accountId: IDS.amex, date: "2026-11-18", currentCents: 20_000, availableCents: null },
      { accountId: IDS.checking, date: "2026-11-30", currentCents: 1, availableCents: 1 },
    ];
    const types = new Map(s.accounts.map((a) => [a.id, a.type] as const));
    expect(netWorthChange(1_000_000, snaps, types, today)).toEqual({ sinceDate: "2026-11-18", changeCents: 1_000_000 - (150_000 - 20_000) });
    expect(netWorthChange(1_000_000, snaps.slice(2), types, today)).toEqual({ historyStarts: "2026-11-30" });
    expect(netWorthChange(1_000_000, [], types, today)).toEqual({ historyStarts: null });
  });
});

describe("card status", () => {
  const amex = s.accounts.find((a) => a.id === IDS.amex)!;
  const liability = (id: string) => s.liabilities.find((l) => l.accountId === id)!;

  it("shows utilization and the amount due when the statement is unpaid", () => {
    expect(cardStatus(amex, 53_615, liability(IDS.amex), today, 30)).toEqual({
      utilizationPct: 18,
      statementCloses: "2026-12-25",
      warn: false,
      statement: { kind: "due", amountCents: 48_620, dueDate: "2026-12-21" },
    });
  });

  it("says the statement is paid when a payment came after it", () => {
    const freedom = s.accounts.find((a) => a.id === IDS.freedom)!;
    expect(cardStatus(freedom, 8_640, liability(IDS.freedom), today, 30).statement).toEqual({ kind: "paid", date: "2026-12-03" });
  });

  it("warns only above the threshold with the statement closing within 5 days", () => {
    const high = makeLiability({ lastStatementIssueDate: "2026-11-21" }); // closes Dec 21
    expect(cardStatus(amex, 120_000, high, today, 30)).toMatchObject({ utilizationPct: 40, warn: true });
    expect(cardStatus(amex, 120_000, liability(IDS.amex), today, 30).warn).toBe(false); // closes Dec 25
    expect(cardStatus(amex, 60_000, high, today, 30).warn).toBe(false); // 20%
  });

  it("says overdue, and copes with no limit or no liabilities data", () => {
    expect(cardStatus(amex, 1, makeLiability({ isOverdue: true }), today, 30).statement).toEqual({ kind: "overdue" });
    const noLimit = makeAccount({ type: "credit", limitCents: null });
    expect(cardStatus(noLimit, 5_000, null, today, 30)).toEqual({ utilizationPct: null, statementCloses: null, warn: false, statement: null });
  });
});

describe("net worth history", () => {
  const types = new Map([["cash", "depository"], ["card", "credit"], ["inv", "investment"]] as const);
  const snap = (accountId: string, date: string, cents: number | null) => ({ accountId, date, currentCents: cents, availableCents: null });

  it("adds each day up: cash and investments, less what's owed", () => {
    const snaps = [snap("cash", "2026-12-01", 100_000), snap("card", "2026-12-01", 30_000), snap("inv", "2026-12-01", 50_000), snap("gone", "2026-12-01", 9)];
    expect(netWorthHistory(snaps, types)).toEqual([{ date: "2026-12-01", cents: 120_000 }]);
  });

  it("carries an account's last balance over a day it has no snapshot for, rather than dropping it", () => {
    const snaps = [snap("cash", "2026-12-01", 100_000), snap("card", "2026-12-01", 30_000), snap("cash", "2026-12-03", 90_000), snap("cash", "2026-12-04", 80_000), snap("card", "2026-12-04", 10_000)];
    expect(netWorthHistory(snaps, types)).toEqual([
      { date: "2026-12-01", cents: 70_000 },
      { date: "2026-12-03", cents: 60_000 },
      { date: "2026-12-04", cents: 70_000 },
    ]);
  });
});

describe("net worth change edges", () => {
  it("counts investments, subtracts loans, and ignores accounts it no longer knows", () => {
    const types = new Map([["inv", "investment"], ["loan", "loan"]] as const);
    const snaps = [
      { accountId: "inv", date: "2026-11-01", currentCents: 100_000, availableCents: null },
      { accountId: "loan", date: "2026-11-01", currentCents: 30_000, availableCents: null },
      { accountId: "gone", date: "2026-11-01", currentCents: 999_999, availableCents: null },
    ];
    expect(netWorthChange(80_000, snaps, types, "2026-12-18")).toEqual({ sinceDate: "2026-11-01", changeCents: 10_000 });
  });
});
