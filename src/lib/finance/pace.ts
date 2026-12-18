import { addDateKeyDays, isoDayFromDateKey } from "@/lib/time-zone";
import { makeClassifier } from "./classify";
import type { FinAccount, FinTx } from "./types";

// "This week's pace" on Home: spending from Monday through today, against the 8-week average
// for the same span of days. Weeks run Monday to Sunday (plan: Weekly recap).

const WEEKS = 8;
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export type WeekPace = {
  weekStart: string;
  throughDay: string;
  spentCents: number;
  /** null until there's at least one earlier week of history. */
  usualCents: number | null;
  weeksOfHistory: number;
};

export function weekPace(txs: FinTx[], accounts: FinAccount[], today: string): WeekPace {
  const classifier = makeClassifier(txs, accounts);
  const dayIndex = isoDayFromDateKey(today);
  const weekStart = addDateKeyDays(today, -dayIndex);
  const spending = txs.filter((t) => classifier.isSpending(t));
  const dayOf = (t: FinTx) => t.authorizedDate ?? t.date;
  const sumBetween = (from: string, to: string) =>
    spending.filter((t) => dayOf(t) >= from && dayOf(t) <= to).reduce((sum, t) => sum + t.amountCents, 0);

  const earliest = txs.reduce<string | null>((min, t) => (min === null || dayOf(t) < min ? dayOf(t) : min), null);
  let weeksOfHistory = 0;
  let total = 0;
  for (let k = 1; k <= WEEKS; k++) {
    const start = addDateKeyDays(weekStart, -7 * k);
    if (earliest === null || addDateKeyDays(start, 6) < earliest) break;
    weeksOfHistory += 1;
    total += sumBetween(start, addDateKeyDays(start, dayIndex));
  }

  return {
    weekStart,
    throughDay: DAY_NAMES[dayIndex],
    spentCents: sumBetween(weekStart, today),
    usualCents: weeksOfHistory > 0 ? Math.round(total / weeksOfHistory) : null,
    weeksOfHistory,
  };
}
