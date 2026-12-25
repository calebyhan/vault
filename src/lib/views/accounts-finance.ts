import { formatCents } from "@/lib/finance/money";
import { cardStatus, netWorth, netWorthChange, netWorthHistory, type SnapshotPoint } from "@/lib/finance/net-worth";
import { owedOnCards } from "@/lib/finance/safe-to-spend";
import type { AccountType } from "@/lib/finance/types";
import { lineChart, type LineChartData } from "@/lib/format/chart";
import { shortDate } from "@/lib/format/date-key";
import type { FinanceData } from "@/lib/queries/finance";
import { dateKeyDayDiff, safeTimeZone, zonedDateKey } from "@/lib/time-zone";
import { HISTORY_MIN_DAYS } from "./account-sheet";

// The money parts of the Accounts tab (plan: UI and navigation → Accounts): the net worth block and
// each card's owed amount, utilization and statement state. Pure.

export type CardView = {
  owedCents: number;
  utilizationPct: number | null;
  thresholdPct: number;
  warn: boolean;
  statement: string | null;
  overdue: boolean;
};

export type AccountsFinance = {
  netWorth: { headline: string; rows: { label: string; cents: number }[]; change: string };
  /** Null until there's a month of snapshots, like the account sheets' charts. */
  history: LineChartData | null;
  cards: Map<string, CardView>;
};

const whole = (cents: number) => formatCents(cents, { dollars: true, whole: true });

/** Net worth day by day, ending at today's live number so the line meets the headline above it. */
function historyChart(snapshots: SnapshotPoint[], types: Map<string, AccountType>, today: string, netCents: number): LineChartData | null {
  const past = netWorthHistory(snapshots, types).filter((d) => d.date < today);
  if (past.length < HISTORY_MIN_DAYS) return null;
  const days = [...past, { date: today, cents: netCents }];
  const span = dateKeyDayDiff(days[0].date, today);
  return lineChart(
    days.map((d) => ({
      // By date, not by position: a missed snapshot leaves its gap.
      x: dateKeyDayDiff(days[0].date, d.date) / span,
      label: shortDate(d.date),
      cents: d.cents,
      usualCents: null,
      readout: `${shortDate(d.date)}: ${whole(d.cents)}`,
    })),
    days.length - 1,
    false
  );
}

export function buildAccountsFinance(data: FinanceData, snapshots: SnapshotPoint[], now: Date): AccountsFinance {
  const today = zonedDateKey(now, safeTimeZone(data.settings.timeZone, "America/New_York"));
  const nw = netWorth(data.accounts, data.txs);

  const types = new Map<string, AccountType>(data.accounts.filter((a) => !a.hidden).map((a) => [a.id, a.type]));
  const change = netWorthChange(nw.netCents, snapshots, types, today);
  let changeText: string;
  if ("sinceDate" in change) {
    const since = shortDate(change.sinceDate);
    changeText =
      change.changeCents > 0
        ? `Up ${whole(change.changeCents)} since ${since}`
        : change.changeCents < 0
          ? `Down ${whole(-change.changeCents)} since ${since}`
          : `No change since ${since}`;
  } else {
    changeText = change.historyStarts ? `History starts ${shortDate(change.historyStarts)}` : "History starts after the first daily snapshot.";
  }

  const rows = [
    { label: "Cash", cents: nw.cashCents },
    { label: "Investments", cents: nw.investmentsCents },
    { label: "Owed on cards", cents: -nw.owedCents },
  ];
  if (nw.loansCents !== 0) rows.push({ label: "Loans", cents: -nw.loansCents });

  const liabilityByAccount = new Map(data.liabilities.map((l) => [l.accountId, l]));
  const accountById = new Map(data.accounts.map((a) => [a.id, a]));
  const cards = new Map<string, CardView>();
  for (const { accountId, owedCents } of owedOnCards(data.accounts, data.txs)) {
    const status = cardStatus(accountById.get(accountId)!, owedCents, liabilityByAccount.get(accountId) ?? null, today, data.settings.utilizationAlertPct);
    let statement: string | null = null;
    if (status.statement?.kind === "overdue") statement = "Overdue";
    else if (status.statement?.kind === "due") statement = `${formatCents(status.statement.amountCents, { dollars: true })} due ${shortDate(status.statement.dueDate)}`;
    else if (status.statement?.kind === "paid") statement = `Statement paid ${shortDate(status.statement.date)}`;
    cards.set(accountId, {
      owedCents,
      utilizationPct: status.utilizationPct,
      thresholdPct: data.settings.utilizationAlertPct,
      warn: status.warn,
      statement,
      overdue: status.statement?.kind === "overdue",
    });
  }

  return { netWorth: { headline: whole(nw.netCents), rows, change: changeText }, history: historyChart(snapshots, types, today, nw.netCents), cards };
}
