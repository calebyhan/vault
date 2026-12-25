import { categoryLabel } from "@/lib/activity/categories";
import { filterHref, merchantHref, parseActivityParams } from "@/lib/activity/params";
import { formatCents } from "@/lib/finance/money";
import { merchantHistory, monthlyTotals, monthSpending } from "@/lib/finance/spending";
import type { FinAccount, FinTx } from "@/lib/finance/types";
import { lineChart, type LineChartData } from "@/lib/format/chart";
import { shortDate } from "@/lib/format/date-key";
import { addMonths, monthEnd, monthOf, monthTitle } from "@/lib/months";

// The Spending tab and its merchant pages (plan: Spending). Pure: words, links and chart points
// from lib/finance/spending's numbers.

export const TREND_MONTHS = 12;
const MERCHANTS_SHOWN = 10;

export type CategoryRow = {
  group: string;
  label: string;
  cents: number;
  /** Bar length against the largest category, 0 to 1. */
  share: number;
  note: string | null;
  href: string;
};
export type MerchantRow = { key: string; label: string; cents: number; note: string; href: string | null };
export type TrendMonth = {
  month: string;
  title: string;
  spentCents: number;
  incomeCents: number;
  groups: Record<string, number>;
  /** Why the month isn't a whole one, if it isn't. */
  note: string | null;
};
export type SpendingView = {
  month: string;
  title: string;
  prev: string | null;
  next: string | null;
  spentCents: number;
  compare: string;
  pace: LineChartData;
  categories: CategoryRow[];
  merchants: MerchantRow[];
  trend: { months: TrendMonth[]; groups: { group: string; label: string }[] } | null;
  activityHref: string;
};

export type SpendingInput = {
  txs: FinTx[];
  accounts: FinAccount[];
  /** merchant_key → my name for it. */
  aliases: Map<string, string>;
  month: string;
  today: string;
  /** The first month with any transaction, imported ones included. */
  firstMonth: string;
  /** The first day the bank connections cover; the v1 import before it is one card only. */
  historyStart: string | null;
};

const whole = (cents: number) => formatCents(cents, { dollars: true, whole: true });
const NO_FILTER = parseActivityParams({});
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const longDate = (dateKey: string) => `${shortDate(dateKey)}, ${dateKey.slice(0, 4)}`;

/** "$40 more than usual"; within a dollar it's about the same. */
function against(cents: number, usualCents: number, same: string): string {
  const delta = cents - usualCents;
  if (Math.abs(delta) < 100) return same;
  return `${whole(Math.abs(delta))} ${delta > 0 ? "more" : "less"} than usual`;
}

function categoryNote(cents: number, usualCents: number | null, complete: boolean): string | null {
  if (usualCents === null) return null;
  if (cents === 0) return `${complete ? "Nothing" : "Nothing yet"}, usually ${whole(usualCents)}`;
  if (usualCents === 0) return "Usually nothing";
  return against(cents, usualCents, "About the same as usual");
}

/** The last `TREND_MONTHS` months: up to today, or up to the month I'm on when that's further back. */
export function trendWindow(month: string, today: string): string[] {
  const current = monthOf(today);
  const end = month < addMonths(current, 1 - TREND_MONTHS) ? month : current;
  return Array.from({ length: TREND_MONTHS }, (_, i) => addMonths(end, i + 1 - TREND_MONTHS));
}

function monthNote(month: string, today: string, historyStart: string | null): string | null {
  if (month === monthOf(today)) return "so far";
  if (historyStart === null) return null;
  if (month < monthOf(historyStart)) return "imported from v1";
  return month === monthOf(historyStart) && historyStart > `${month}-01` ? `history starts ${shortDate(historyStart)}` : null;
}

export function buildSpending(input: SpendingInput): SpendingView {
  const { txs, accounts, aliases, month, today, firstMonth, historyStart } = input;
  const m = monthSpending(txs, accounts, month, today, historyStart);
  const range = m.complete ? ({ range: "custom", from: `${month}-01`, to: monthEnd(month) } as const) : ({ range: "this-month" } as const);

  const largest = Math.max(0, ...m.groups.map((g) => g.cents));
  const categories = m.groups.map((g) => ({
    group: g.group,
    label: categoryLabel(g.group),
    cents: g.cents,
    share: largest > 0 ? Math.max(0, g.cents) / largest : 0,
    note: categoryNote(g.cents, g.usualCents, m.complete),
    href: filterHref(NO_FILTER, { categories: [g.group], ...range }),
  }));

  const pace = lineChart(
    m.days.map((d, i) => {
      const usual = d.usualCents === null ? null : `usually ${whole(d.usualCents)}`;
      const spent = d.cents === null ? null : `${whole(d.cents)} spent`;
      return {
        x: i / (m.days.length - 1),
        label: shortDate(d.date),
        cents: d.cents,
        usualCents: d.usualCents,
        readout: `By ${shortDate(d.date)}: ${[spent, usual].filter(Boolean).join(", ") || "not yet"}`,
      };
    }),
    m.days.filter((d) => d.cents !== null).length - 1,
    true
  );

  const months = trendWindow(month, today).filter((t) => t >= firstMonth);
  const totals = monthlyTotals(txs, accounts, months, today);
  const byGroup = new Map<string, number>();
  for (const t of totals) for (const [group, cents] of Object.entries(t.groups)) byGroup.set(group, (byGroup.get(group) ?? 0) + cents);

  return {
    month,
    title: monthTitle(month),
    prev: month > firstMonth ? addMonths(month, -1) : null,
    next: m.complete ? addMonths(month, 1) : null,
    spentCents: m.spentCents,
    compare:
      m.usualCents === null
        ? "Comparisons start after two full months of history."
        : `${against(m.spentCents, m.usualCents, "About the same as usual")}${m.complete ? "" : ` by ${shortDate(m.through)}`}`,
    pace,
    categories,
    merchants: m.merchants.slice(0, MERCHANTS_SHOWN).map((x) => ({
      key: x.merchantKey ?? x.name,
      label: (x.merchantKey && aliases.get(x.merchantKey)) || x.name,
      cents: x.cents,
      note: count(x.count, "charge"),
      href: x.merchantKey ? merchantHref(x.merchantKey) : null,
    })),
    trend:
      months.length < 2
        ? null
        : {
            months: totals.map((t) => ({ ...t, title: monthTitle(t.month), note: monthNote(t.month, today, historyStart) })),
            groups: [...byGroup].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([group]) => ({ group, label: categoryLabel(group) })),
          },
    activityHref: filterHref(NO_FILTER, range),
  };
}

export type MerchantView = {
  name: string;
  totalCents: number;
  count: number;
  averageCents: number;
  since: string;
  last: string;
  months: TrendMonth[];
  activityHref: string;
};

/** One merchant: `txs` is every row with its key. Null when I've never spent anything there. */
export function buildMerchant(input: { txs: FinTx[]; accounts: FinAccount[]; aliases: Map<string, string>; merchantKey: string; today: string }): MerchantView | null {
  const { txs, accounts, aliases, merchantKey, today } = input;
  const history = merchantHistory(txs, accounts);
  if (!history) return null;
  const latest = txs.reduce((a, b) => (b.date >= a.date ? b : a));
  return {
    name: aliases.get(merchantKey) ?? latest.merchantName ?? latest.name ?? merchantKey,
    totalCents: history.totalCents,
    count: history.count,
    averageCents: history.averageCents,
    since: `Since ${longDate(history.firstDate)}`,
    last: longDate(history.lastDate),
    months: monthlyTotals(txs, accounts, trendWindow(monthOf(today), today), today).map((t) => ({
      ...t,
      title: monthTitle(t.month),
      note: t.month === monthOf(today) ? "so far" : null,
    })),
    activityHref: filterHref(NO_FILTER, { merchant: merchantKey }),
  };
}
