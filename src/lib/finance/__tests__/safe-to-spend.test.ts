import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { makeAccount, makeStream, makeTx } from "@/test/factories";
import { collegeStudent, IDS, shiftScenario } from "@/test/scenario";
import { committedBills, owedOnCards, safeToSpend, usualDailySpendCents } from "../safe-to-spend";

const s = collegeStudent();
const today = "2026-12-18";

describe("owed on cards", () => {
  it("adds pending charges to each card's current balance", () => {
    expect(owedOnCards(s.accounts, s.txs)).toEqual([
      { accountId: IDS.amex, owedCents: 51_275 + 2_340 },
      { accountId: IDS.freedom, owedCents: 8_640 },
    ]);
  });

  it("counts a card with no balance yet as owing nothing", () => {
    const card = makeAccount({ id: "c", type: "credit", currentCents: null });
    expect(owedOnCards([card], [])).toEqual([{ accountId: "c", owedCents: 0 }]);
  });
});

describe("committed bills", () => {
  it("takes active outflow streams due within the horizon, on any account, at their latest price", () => {
    expect(committedBills(s.streams, today, 30).map((b) => [b.streamId, b.date, b.amountCents])).toEqual([
      [IDS.spotify, "2026-12-28", 1_299],
      [IDS.phone, "2027-01-02", 4_500],
      [IDS.notion, "2027-01-05", 1_000],
    ]);
  });

  it("leaves out quiet streams, card payments, transfers, inflows and inactive streams", () => {
    const ids = committedBills(s.streams, today, 30).map((b) => b.streamId);
    expect(ids).not.toContain(IDS.gym);
    expect(ids).not.toContain(IDS.amexPayment);
    expect(ids).not.toContain(IDS.parents);
    const transfer = makeStream({ pfcPrimary: "TRANSFER_OUT", predictedNextDate: "2026-12-20" });
    const inactive = makeStream({ isActive: false, predictedNextDate: "2026-12-20" });
    expect(committedBills([transfer, inactive], today, 30)).toEqual([]);
  });

  it("repeats a weekly stream for every week in the horizon", () => {
    const weekly = makeStream({ id: "w", frequency: "WEEKLY", lastCents: 500, lastDate: "2026-12-14", predictedNextDate: "2026-12-21" });
    expect(committedBills([weekly], today, 30).map((b) => b.date)).toEqual(["2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"]);
  });

  it("counts a charge Plaid expected but hasn't seen yet as due today", () => {
    const late = makeStream({ id: "late", lastDate: "2026-11-10", predictedNextDate: "2026-12-10", lastCents: 800 });
    expect(committedBills([late], today, 30)[0]).toMatchObject({ date: today, amountCents: 800 });
  });

  it("falls back to the average when there's no last amount, and skips streams with no amount or date", () => {
    const avgOnly = makeStream({ id: "avg", lastCents: null, averageCents: 700, predictedNextDate: "2026-12-20" });
    const noAmount = makeStream({ lastCents: null, averageCents: null, predictedNextDate: "2026-12-20" });
    const noDate = makeStream({ predictedNextDate: null });
    expect(committedBills([avgOnly, noAmount, noDate], today, 30).map((b) => b.amountCents)).toEqual([700]);
  });
});

describe("usual daily spending", () => {
  it("is the 8-week average of spending outside recurring streams, refunds netted", () => {
    expect(usualDailySpendCents(s.txs, s.accounts, s.streams, today)).toBe(2_235);
  });

  it("is zero with no history, never negative", () => {
    expect(usualDailySpendCents([], s.accounts, [], today)).toBe(0);
    const refundOnly = makeTx({ accountId: IDS.freedom, date: "2026-12-10", amountCents: -5_000 });
    expect(usualDailySpendCents([refundOnly], s.accounts, [], today)).toBe(0);
  });
});

describe("safe to spend", () => {
  it("is cash − owed on cards − committed − buffer, with the runway at the usual pace", () => {
    const result = safeToSpend(s, s.now);
    expect(result).toMatchObject({
      today,
      cashCents: 190_412,
      owedCents: 62_255,
      committedCents: 6_799,
      bufferCents: 20_000,
      safeCents: 101_358,
      dailySpendCents: 2_235,
      runwayDays: 45,
      state: "comfortable",
      perDayUntilIncome: null,
      shortBecause: null,
    });
    expect(result.cash.map((c) => c.accountId)).toEqual([IDS.checking]);
  });

  it("reads Tight under a week of runway", () => {
    const poorer = { ...s, accounts: s.accounts.map((a) => (a.id === IDS.checking ? { ...a, availableCents: 100_000 } : a)) };
    // 100,000 − 62,255 − 6,799 − 20,000 = 10,946 → 4 days at 2,235/day
    expect(safeToSpend(poorer, s.now)).toMatchObject({ safeCents: 10_946, runwayDays: 4, state: "tight" });
  });

  it("reads Short below zero and names the first bill that causes it", () => {
    const short = { ...s, accounts: s.accounts.map((a) => (a.id === IDS.checking ? { ...a, availableCents: 84_000 } : a)) };
    // 84,000 − 62,255 − 20,000 = 1,745 left before bills; Spotify (1,299) fits, the phone bill doesn't.
    expect(safeToSpend(short, s.now)).toMatchObject({ safeCents: -5_054, runwayDays: 0, state: "short", shortBecause: { streamId: IDS.phone } });
  });

  it("blames the cards when cash doesn't cover them before any bill", () => {
    const broke = { ...s, accounts: s.accounts.map((a) => (a.id === IDS.checking ? { ...a, availableCents: 50_000 } : a)) };
    expect(safeToSpend(broke, s.now)).toMatchObject({ state: "short", shortBecause: "cards" });
  });

  it("shows $/day until the next income date when one is set", () => {
    const withIncome = { ...s, settings: { ...s.settings, nextIncomeDate: "2026-12-28" } };
    expect(safeToSpend(withIncome, s.now).perDayUntilIncome).toEqual({ date: "2026-12-28", days: 10, cents: 10_135 });
    const past = { ...s, settings: { ...s.settings, nextIncomeDate: "2026-12-01" } };
    expect(safeToSpend(past, s.now).perDayUntilIncome).toBeNull();
  });

  it("has an open-ended runway when there's no spending history", () => {
    const quiet = { ...s, txs: [] };
    expect(safeToSpend(quiet, s.now)).toMatchObject({ dailySpendCents: 0, runwayDays: null, state: "comfortable" });
  });

  it("uses the current balance for spending cash without an available balance", () => {
    const noAvail = { ...s, accounts: s.accounts.map((a) => (a.id === IDS.checking ? { ...a, availableCents: null } : a)) };
    expect(safeToSpend(noAvail, s.now).cashCents).toBe(191_412);
  });

  it("dates 'today' in my time zone", () => {
    // 03:00 UTC on Dec 19 is still Dec 18 in New York.
    expect(safeToSpend(s, new Date("2026-12-19T03:00:00Z")).today).toBe("2026-12-18");
  });
});

describe("properties", () => {
  const amountArb = fc.integer({ min: 1, max: 500_000 });

  it("a new card charge never raises safe to spend; a refund never lowers it", () => {
    const base = safeToSpend(s, s.now).safeCents;
    fc.assert(
      fc.property(amountArb, (cents) => {
        const charge = makeTx({ accountId: IDS.amex, date: today, pending: true, amountCents: cents });
        const refund = makeTx({ accountId: IDS.amex, date: today, pending: true, amountCents: -cents });
        return (
          safeToSpend({ ...s, txs: [...s.txs, charge] }, s.now).safeCents <= base &&
          safeToSpend({ ...s, txs: [...s.txs, refund] }, s.now).safeCents >= base
        );
      })
    );
  });
});

describe("time translation", () => {
  it("moving the whole scenario in time leaves safe to spend and the runway unchanged (E2E relies on this)", () => {
    fc.assert(
      fc.property(fc.integer({ min: -400, max: 400 }), (days) => {
        const moved = shiftScenario(s, days);
        const r = safeToSpend(moved, moved.now);
        return r.safeCents === 101_358 && r.runwayDays === 45 && r.committedCents === 6_799;
      }),
      { numRuns: 60 }
    );
  });
});
