import { addDateKeyDays, dateKeyDayDiff, safeTimeZone, zonedDateKey } from "@/lib/time-zone";
import { isQuiet, nextOccurrence } from "./cadence";
import { makeClassifier } from "./classify";
import type { FinAccount, FinSettings, FinStream, FinTx } from "./types";

// Safe to spend (plan: MVP feature specs → Safe to spend). All integer cents.
//   safe = cash − owed on cards − committed − buffer
//   runway = safe ÷ usual daily spending (8 weeks, outside recurring streams)

export const BASELINE_DAYS = 56;
const TIGHT_DAYS = 7;

export type Bill = {
  streamId: string;
  accountId: string | null;
  label: string;
  date: string;
  amountCents: number;
};

/** Card payments and transfers are already in "owed on cards", so they're never a bill. */
function isBillStream(stream: FinStream): boolean {
  const pfc = stream.pfcPrimary ?? "";
  return stream.direction === "outflow" && stream.isActive && !pfc.startsWith("TRANSFER_") && pfc !== "LOAN_PAYMENTS";
}

/** What each card owes now: its current balance plus pending charges (Gate B checks this per issuer). */
export function owedOnCards(accounts: FinAccount[], txs: FinTx[]): { accountId: string; owedCents: number }[] {
  return accounts
    .filter((a) => a.type === "credit")
    .map((card) => {
      const pending = txs.filter((t) => t.accountId === card.id && t.pending).reduce((sum, t) => sum + t.amountCents, 0);
      return { accountId: card.id, owedCents: (card.currentCents ?? 0) + pending };
    });
}

/** Every expected charge from an outflow stream in [today, today + horizon], on any account. */
export function committedBills(streams: FinStream[], today: string, horizonDays: number): Bill[] {
  const end = addDateKeyDays(today, horizonDays);
  const bills: Bill[] = [];
  for (const stream of streams) {
    if (!isBillStream(stream) || isQuiet(stream, today) || !stream.predictedNextDate) continue;
    const amountCents = stream.lastCents ?? stream.averageCents;
    if (amountCents === null || amountCents <= 0) continue;
    const label = stream.merchantName ?? stream.description ?? "Recurring charge";
    // Expected but not seen yet: still owed, so it's due today.
    let date: string | null = stream.predictedNextDate < today ? today : stream.predictedNextDate;
    while (date !== null && date <= end) {
      bills.push({ streamId: stream.id, accountId: stream.accountId, label, date, amountCents });
      date = nextOccurrence(date, stream.frequency);
    }
  }
  return bills.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}

/** The 8-week daily average of spending that isn't part of a recurring stream (those are committed). */
export function usualDailySpendCents(txs: FinTx[], accounts: FinAccount[], streams: FinStream[], today: string): number {
  const classifier = makeClassifier(txs, accounts);
  const recurring = new Set(streams.flatMap((s) => s.transactionIds));
  const from = addDateKeyDays(today, -BASELINE_DAYS);
  const total = txs
    .filter((t) => !recurring.has(t.id) && classifier.isSpending(t))
    .filter((t) => {
      const day = t.authorizedDate ?? t.date;
      return day >= from && day < today;
    })
    .reduce((sum, t) => sum + t.amountCents, 0);
  return Math.max(0, Math.round(total / BASELINE_DAYS));
}

export type SafeToSpend = {
  today: string;
  cash: { accountId: string; cents: number }[];
  cashCents: number;
  cards: { accountId: string; owedCents: number }[];
  owedCents: number;
  bills: Bill[];
  committedCents: number;
  bufferCents: number;
  safeCents: number;
  dailySpendCents: number;
  /** Whole days the money lasts at the usual pace; null when there's no spending history. */
  runwayDays: number | null;
  state: "comfortable" | "tight" | "short";
  perDayUntilIncome: { date: string; days: number; cents: number } | null;
  /** When short: the first bill that takes it below zero, or "cards" if cash doesn't cover them. */
  shortBecause: Bill | "cards" | null;
};

export function safeToSpend(
  input: { accounts: FinAccount[]; txs: FinTx[]; streams: FinStream[]; settings: FinSettings },
  now: Date
): SafeToSpend {
  const { accounts, txs, streams, settings } = input;
  const today = zonedDateKey(now, safeTimeZone(settings.timeZone, "America/New_York"));

  const cash = accounts
    .filter((a) => a.isSpendingCash)
    .map((a) => ({ accountId: a.id, cents: a.availableCents ?? a.currentCents ?? 0 }));
  const cashCents = cash.reduce((sum, c) => sum + c.cents, 0);
  const cards = owedOnCards(accounts, txs);
  const owedCents = cards.reduce((sum, c) => sum + c.owedCents, 0);
  const bills = committedBills(streams, today, settings.billsHorizonDays);
  const committedCents = bills.reduce((sum, b) => sum + b.amountCents, 0);
  const bufferCents = settings.bufferCents;
  const safeCents = cashCents - owedCents - committedCents - bufferCents;

  const dailySpendCents = usualDailySpendCents(txs, accounts, streams, today);
  const runwayDays = safeCents <= 0 ? 0 : dailySpendCents === 0 ? null : Math.floor(safeCents / dailySpendCents);
  const state = safeCents < 0 ? "short" : runwayDays !== null && runwayDays < TIGHT_DAYS ? "tight" : "comfortable";

  let shortBecause: SafeToSpend["shortBecause"] = null;
  if (state === "short") {
    let left = cashCents - owedCents - bufferCents;
    shortBecause = left < 0 ? "cards" : null;
    for (const bill of bills) {
      if (shortBecause) break;
      left -= bill.amountCents;
      if (left < 0) shortBecause = bill;
    }
  }

  let perDayUntilIncome: SafeToSpend["perDayUntilIncome"] = null;
  if (settings.nextIncomeDate && settings.nextIncomeDate > today) {
    const days = dateKeyDayDiff(today, settings.nextIncomeDate);
    perDayUntilIncome = { date: settings.nextIncomeDate, days, cents: Math.floor(Math.max(0, safeCents) / days) };
  }

  return {
    today,
    cash,
    cashCents,
    cards,
    owedCents,
    bills,
    committedCents,
    bufferCents,
    safeCents,
    dailySpendCents,
    runwayDays,
    state,
    perDayUntilIncome,
    shortBecause,
  };
}
