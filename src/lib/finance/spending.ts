import { addMonths, daysInMonth, monthOf } from "@/lib/months";
import { makeClassifier } from "./classify";
import { spentOn } from "./day";
import type { FinAccount, FinTx } from "./types";

// The Spending tab's numbers (plan: Spending). Everything goes through the shared classifier, so a
// month here is the same month Recurring and Activity show. Pure; integer cents.

const BASELINE_MONTHS = 6;
/** Under two whole months there's too little to call anything usual (as in the recap). */
const COMPARE_MIN_MONTHS = 2;

export type GroupTotal = { group: string; cents: number; usualCents: number | null };
export type MerchantTotal = { merchantKey: string | null; name: string; cents: number; count: number };
/** Running totals at the end of a day; cents is null for a day that hasn't happened. */
export type SpendingDay = { date: string; cents: number | null; usualCents: number | null };

export type MonthSpending = {
  month: string;
  /** The last day counted: today, or the month's last day. */
  through: string;
  complete: boolean;
  spentCents: number;
  /** Average over earlier whole months, through the same day; null with too little history. */
  usualCents: number | null;
  usualMonths: number;
  groups: GroupTotal[];
  merchants: MerchantTotal[];
  days: SpendingDay[];
};

const sum = (txs: FinTx[]) => txs.reduce((total, t) => total + t.amountCents, 0);
const dayOfMonth = (t: FinTx) => Number(spentOn(t).slice(8));
const dayKey = (month: string, day: number) => `${month}-${String(day).padStart(2, "0")}`;

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const existing = groups.get(key(row));
    if (existing) existing.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

/** `historyStart`: the first day the bank data covers. A month it starts partway through isn't averaged. */
export function monthSpending(txs: FinTx[], accounts: FinAccount[], month: string, today: string, historyStart: string | null): MonthSpending {
  const classifier = makeClassifier(txs, accounts);
  const spending = txs.filter((t) => spentOn(t) <= today && classifier.isSpending(t));
  const byMonth = groupBy(spending, (t) => monthOf(spentOn(t)));

  const length = daysInMonth(month);
  const complete = month < monthOf(today);
  const lastDay = complete ? length : Number(today.slice(8));

  const baseline = Array.from({ length: BASELINE_MONTHS }, (_, i) => addMonths(month, -1 - i)).filter(
    (m) => historyStart !== null && `${m}-01` >= historyStart
  );
  const comparable = baseline.length >= COMPARE_MIN_MONTHS;
  // The month's last day stands for a whole month, whatever its length: Feb 28 is compared with Jan 31.
  const throughDay = (m: string, day: number) => (day === length ? daysInMonth(m) : day);
  const usual = (day: number, pick: (t: FinTx) => boolean = () => true): number | null =>
    comparable
      ? Math.round(sum(baseline.flatMap((m) => (byMonth.get(m) ?? []).filter((t) => dayOfMonth(t) <= throughDay(m, day) && pick(t)))) / baseline.length)
      : null;

  const own = byMonth.get(month) ?? [];
  const groupNames = new Set([...own, ...baseline.flatMap((m) => byMonth.get(m) ?? [])].map((t) => t.spendingGroup));
  const groups = [...groupNames]
    .map((group) => ({ group, cents: sum(own.filter((t) => t.spendingGroup === group)), usualCents: usual(lastDay, (t) => t.spendingGroup === group) }))
    .filter((g) => g.cents !== 0 || (g.usualCents ?? 0) !== 0)
    .sort((a, b) => b.cents - a.cents || (b.usualCents ?? 0) - (a.usualCents ?? 0) || a.group.localeCompare(b.group));

  const merchants = [...groupBy(own, (t) => t.merchantKey ?? `\u0000${t.name ?? t.id}`).values()]
    .map((rows) => {
      const latest = rows.reduce((a, b) => (spentOn(b) >= spentOn(a) ? b : a));
      return {
        merchantKey: latest.merchantKey,
        name: latest.merchantName ?? latest.name ?? "Unknown",
        cents: sum(rows),
        count: rows.filter((t) => t.amountCents > 0).length,
      };
    })
    .filter((m) => m.cents > 0)
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));

  const days = Array.from({ length }, (_, i) => {
    const day = i + 1;
    return {
      date: dayKey(month, day),
      cents: day <= lastDay ? sum(own.filter((t) => dayOfMonth(t) <= day)) : null,
      usualCents: usual(day),
    };
  });

  return {
    month,
    through: dayKey(month, lastDay),
    complete,
    spentCents: sum(own),
    usualCents: usual(lastDay),
    usualMonths: baseline.length,
    groups,
    merchants,
    days,
  };
}

export type MonthTotals = { month: string; spentCents: number; incomeCents: number; groups: Record<string, number> };

/** Spending and income for each month, through today. */
export function monthlyTotals(txs: FinTx[], accounts: FinAccount[], months: string[], today: string): MonthTotals[] {
  const classifier = makeClassifier(txs, accounts);
  const byMonth = groupBy(txs.filter((t) => spentOn(t) <= today), (t) => monthOf(spentOn(t)));
  return months.map((month) => {
    const rows = byMonth.get(month) ?? [];
    const spending = rows.filter((t) => classifier.isSpending(t));
    return {
      month,
      spentCents: sum(spending),
      incomeCents: rows.filter((t) => classifier.isIncome(t)).reduce((total, t) => total - t.amountCents, 0),
      groups: Object.fromEntries([...groupBy(spending, (t) => t.spendingGroup)].map(([group, own]) => [group, sum(own)])),
    };
  });
}

export type MerchantHistory = { totalCents: number; count: number; averageCents: number; firstDate: string; lastDate: string };

/** One merchant over all its history: the total is net of refunds; visits and the average are charges only. */
export function merchantHistory(txs: FinTx[], accounts: FinAccount[]): MerchantHistory | null {
  const classifier = makeClassifier(txs, accounts);
  const spending = txs.filter((t) => classifier.isSpending(t));
  const charges = spending.filter((t) => t.amountCents > 0);
  if (charges.length === 0) return null;
  const dates = charges.map(spentOn).sort();
  return {
    totalCents: sum(spending),
    count: charges.length,
    averageCents: Math.round(sum(charges) / charges.length),
    firstDate: dates[0],
    lastDate: dates.at(-1)!,
  };
}
