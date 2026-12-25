import { addDateKeyDays, dateKeyDayDiff } from "@/lib/time-zone";
import { addMonthsKey } from "./cadence";
import { owedOnCards } from "./safe-to-spend";
import type { AccountType, FinAccount, FinLiability, FinTx } from "./types";

// Accounts tab: net worth, its change, and each card's utilization and statement state
// (plan: UI and navigation → Accounts).

const CHANGE_LOOKBACK_DAYS = 30;
const CLOSE_WARNING_DAYS = 5;

export type NetWorth = { cashCents: number; investmentsCents: number; owedCents: number; loansCents: number; netCents: number };

/** Cash (every depository account) + investments − what cards owe (pending included) − loans. Hidden accounts are left out. */
export function netWorth(accounts: FinAccount[], txs: FinTx[]): NetWorth {
  const shown = accounts.filter((a) => !a.hidden);
  const sum = (type: AccountType, pick: (a: FinAccount) => number | null) =>
    shown.filter((a) => a.type === type).reduce((total, a) => total + (pick(a) ?? 0), 0);
  const cashCents = sum("depository", (a) => a.availableCents ?? a.currentCents);
  const investmentsCents = sum("investment", (a) => a.currentCents);
  const loansCents = sum("loan", (a) => a.currentCents);
  const owedCents = owedOnCards(shown, txs).reduce((total, c) => total + c.owedCents, 0);
  return { cashCents, investmentsCents, owedCents, loansCents, netCents: cashCents + investmentsCents - owedCents - loansCents };
}

export type SnapshotPoint = { accountId: string; date: string; currentCents: number | null; availableCents: number | null };

/** What one balance adds to net worth; null for an account that doesn't count (hidden, or no longer linked). */
function worth(s: SnapshotPoint, type: AccountType | undefined): number | null {
  switch (type) {
    case "depository":
      return s.availableCents ?? s.currentCents ?? 0;
    case "investment":
      return s.currentCents ?? 0;
    case "credit":
    case "loan":
      return -(s.currentCents ?? 0);
    default:
      return null;
  }
}

/**
 * Net worth on each day that has a snapshot, oldest first. An account with no row for a day keeps its
 * last balance: a missed one isn't money gone. Before its first row it isn't counted, so linking an
 * account steps the line up or down.
 */
export function netWorthHistory(snapshots: SnapshotPoint[], types: Map<string, AccountType>): { date: string; cents: number }[] {
  const latest = new Map<string, number>();
  const byDay = new Map<string, number>();
  for (const s of [...snapshots].sort((a, b) => a.date.localeCompare(b.date))) {
    const cents = worth(s, types.get(s.accountId));
    if (cents === null) continue;
    latest.set(s.accountId, cents);
    byDay.set(s.date, [...latest.values()].reduce((total, c) => total + c, 0));
  }
  return [...byDay].map(([date, cents]) => ({ date, cents }));
}

/** "Up $240 since Nov 17": against the latest snapshot at least 30 days old, else when history starts. */
export function netWorthChange(
  currentNetCents: number,
  snapshots: SnapshotPoint[],
  types: Map<string, AccountType>,
  today: string
): { sinceDate: string; changeCents: number } | { historyStarts: string | null } {
  const cutoff = addDateKeyDays(today, -CHANGE_LOOKBACK_DAYS);
  const dates = [...new Set(snapshots.map((s) => s.date))].sort();
  const since = dates.filter((d) => d <= cutoff).at(-1);
  if (!since) return { historyStarts: dates[0] ?? null };

  const then = snapshots.filter((s) => s.date === since).reduce((total, s) => total + (worth(s, types.get(s.accountId)) ?? 0), 0);
  return { sinceDate: since, changeCents: currentNetCents - then };
}

export type StatementState =
  | { kind: "overdue" }
  | { kind: "due"; amountCents: number; dueDate: string }
  | { kind: "paid"; date: string };

export type CardStatus = {
  utilizationPct: number | null;
  /** Estimated: the last statement date plus one month. */
  statementCloses: string | null;
  /** Over the alert threshold with the statement closing within 5 days (the bar never cries wolf mid-cycle). */
  warn: boolean;
  statement: StatementState | null;
};

export function cardStatus(
  card: FinAccount,
  owedCents: number,
  liability: FinLiability | null,
  today: string,
  thresholdPct: number
): CardStatus {
  const utilizationPct = card.limitCents ? Math.round((owedCents / card.limitCents) * 100) : null;
  const statementCloses = liability?.lastStatementIssueDate ? addMonthsKey(liability.lastStatementIssueDate, 1) : null;
  const daysToClose = statementCloses ? dateKeyDayDiff(today, statementCloses) : null;
  const warn =
    utilizationPct !== null && utilizationPct > thresholdPct && daysToClose !== null && daysToClose >= 0 && daysToClose <= CLOSE_WARNING_DAYS;

  let statement: StatementState | null = null;
  if (liability?.isOverdue) {
    statement = { kind: "overdue" };
  } else if (liability?.lastPaymentDate && liability.lastStatementIssueDate && liability.lastPaymentDate >= liability.lastStatementIssueDate) {
    statement = { kind: "paid", date: liability.lastPaymentDate };
  } else if (liability?.nextPaymentDueDate && (liability.lastStatementBalanceCents ?? 0) > 0) {
    statement = { kind: "due", amountCents: liability.lastStatementBalanceCents!, dueDate: liability.nextPaymentDueDate };
  }
  return { utilizationPct, statementCloses, warn, statement };
}
