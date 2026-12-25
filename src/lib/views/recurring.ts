import { makeClassifier } from "@/lib/finance/classify";
import { spentOn } from "@/lib/finance/day";
import { formatCents } from "@/lib/finance/money";
import { radar } from "@/lib/finance/radar";
import type { FinTx, Frequency } from "@/lib/finance/types";
import { shortDate } from "@/lib/format/date-key";
import type { FinanceData } from "@/lib/queries/finance";
import { safeTimeZone, zonedDateKey } from "@/lib/time-zone";

// The Recurring tab (plan: UI and navigation → Recurring): the subscription radar, then three
// months of income set against spending, grouped by source. Pure.

const FREQUENCY_WORDS: Record<Frequency, string> = {
  WEEKLY: "Weekly",
  BIWEEKLY: "Every 2 weeks",
  SEMI_MONTHLY: "Twice a month",
  MONTHLY: "Monthly",
  ANNUALLY: "Yearly",
  UNKNOWN: "Recurring",
};
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const PERSON_TO_PERSON = /\b(zelle|venmo|cash ?app|paypal)\b/i;
const MONTHS_SHOWN = 3;

export type RadarRowView = {
  streamId: string;
  label: string;
  detail: string;
  flags: string[];
  lastCents: number | null;
  yearlyCents: number | null;
  quiet: boolean;
  userStatus: "keep" | "review" | null;
};

export type Deposit = { id: string; date: string; amountCents: number; counted: boolean };
export type IncomeSource = {
  merchantKey: string | null;
  label: string;
  alias: string | null;
  kind: "person" | "direct" | "other";
  totalCents: number;
  deposits: Deposit[];
};
export type IncomeMonth = { label: string; month: string; incomeCents: number; spendingCents: number; sources: IncomeSource[] };

export type Alias = { merchantKey: string; alias: string };

export type RecurringView = {
  totals: { monthlyCents: number; yearlyCents: number };
  rows: RadarRowView[];
  income: IncomeMonth[];
};

function monthsBack(today: string, count: number): string[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    return d.toISOString().slice(0, 7);
  });
}

function sourceKind(tx: FinTx): IncomeSource["kind"] {
  if (tx.category === "TRANSFER_IN" || PERSON_TO_PERSON.test(tx.name ?? "")) return "person";
  if (tx.category === "INCOME" || tx.category?.startsWith("INCOME_")) return "direct";
  return "other";
}

export function buildRecurring(data: FinanceData, aliases: Alias[], now: Date): RecurringView {
  const today = zonedDateKey(now, safeTimeZone(data.settings.timeZone, "America/New_York"));
  const r = radar(data.streams, data.txs, today);

  const rows: RadarRowView[] = r.rows.map((row) => {
    const cadence = FREQUENCY_WORDS[row.frequency];
    let detail = cadence;
    if (row.quiet && row.lastDate) detail = `${cadence}, last charged ${shortDate(row.lastDate)}`;
    else if (row.predictedNextDate) detail = `${cadence}, ${row.predictedNextDate < today ? "expected" : "next"} ${shortDate(row.predictedNextDate)}`;
    const flags: string[] = [];
    if (row.priceUp) flags.push(`Price up from ${formatCents(row.priceUp.fromCents)}`);
    if (row.isNew) flags.push("New");
    if (row.quiet) flags.push("Quiet: probably cancelled");
    return {
      streamId: row.streamId,
      label: row.label,
      detail,
      flags,
      lastCents: row.lastCents,
      yearlyCents: row.yearlyCents,
      quiet: row.quiet,
      userStatus: row.userStatus,
    };
  });

  const classifier = makeClassifier(data.txs, data.accounts);
  const aliasOf = new Map(aliases.map((a) => [a.merchantKey, a.alias]));
  const isDeposit = (t: FinTx) =>
    classifier.isIncome(t) || (t.incomeOverride === false && classifier.isIncome({ ...t, incomeOverride: null }));

  const income: IncomeMonth[] = monthsBack(today, MONTHS_SHOWN).map((month) => {
    const inMonth = (day: string) => day.startsWith(month);
    const spendingCents = data.txs
      .filter((t) => inMonth(spentOn(t)) && classifier.isSpending(t))
      .reduce((sum, t) => sum + t.amountCents, 0);

    const bySource = new Map<string, IncomeSource>();
    for (const t of data.txs.filter((t) => inMonth(spentOn(t)) && isDeposit(t)).sort((a, b) => spentOn(a).localeCompare(spentOn(b)))) {
      const key = t.merchantKey ?? t.name ?? t.id;
      const alias = t.merchantKey ? aliasOf.get(t.merchantKey) ?? null : null;
      const source = bySource.get(key) ?? {
        merchantKey: t.merchantKey,
        label: alias ?? t.merchantName ?? t.name ?? "Deposit",
        alias,
        kind: sourceKind(t),
        totalCents: 0,
        deposits: [],
      };
      const counted = classifier.isIncome(t);
      source.deposits.push({ id: t.id, date: spentOn(t), amountCents: -t.amountCents, counted });
      if (counted) source.totalCents += -t.amountCents;
      bySource.set(key, source);
    }
    const sources = [...bySource.values()].sort((a, b) => b.totalCents - a.totalCents || a.label.localeCompare(b.label));

    return {
      label: MONTH_NAMES[Number(month.slice(5)) - 1],
      month,
      incomeCents: sources.reduce((sum, s) => sum + s.totalCents, 0),
      spendingCents,
      sources,
    };
  });

  return { totals: { monthlyCents: r.monthlyTotalCents, yearlyCents: r.yearlyTotalCents }, rows, income };
}
