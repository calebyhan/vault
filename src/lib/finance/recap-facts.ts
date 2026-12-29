import { categoryLabel } from "@/lib/activity/categories";
import { shortInstitution } from "@/lib/format/institution";
import { addDateKeyDays, isoDayFromDateKey } from "@/lib/time-zone";
import { isBillStream, isQuiet } from "./cadence";
import { makeClassifier } from "./classify";
import { spentOn as dayOf } from "./day";
import { merchantKey } from "./merchant-key";
import type { SnapshotPoint } from "./net-worth";
import { priceIncrease, streamCharges, streamLabel } from "./radar";
import { committedBills } from "./safe-to-spend";
import type { FinAccount, FinLiability, FinStream, FinTx } from "./types";

// The weekly recap's facts (plan: Weekly recap → Facts). Code decides every number; the model only
// writes them up. Pure and deterministic for a given week, so any recap can be rebuilt from its
// stored facts. All integer cents. A transaction belongs to the week of its authorized date, falling
// back to its posted date; pending charges count.

const BASELINE_WEEKS = 8;
const TOP_MERCHANTS = 5;
const MEDIAN_MIN_SAMPLES = 5;
const COMPARE_MIN_WEEKS = 2;

export type RecapInput = {
  accounts: FinAccount[];
  txs: FinTx[];
  streams: FinStream[];
  liabilities: FinLiability[];
  snapshots: SnapshotPoint[];
  /** merchant_key → my label ("Parents"), from counterparty_aliases. */
  aliases: Map<string, string>;
  /** The user's earliest transaction date; the loaded rows may be a window. Null: use the rows. */
  historyStart: string | null;
  /** From eligibility, as sentences: "Amex hasn't synced since Thursday." */
  notes: string[];
};

export type CategoryFact = {
  category: string;
  label: string;
  cents: number;
  /** Weekly average over the baseline weeks; null with no earlier week. */
  baselineCents: number | null;
  deltaCents: number | null;
  /** Null when the baseline is zero or missing. */
  pct: number | null;
};

export type RecapFacts = {
  weekStart: string;
  weekEnd: string;
  /** Every spending charge in the week, bills included. */
  spentCents: number;
  /** The part of spentCents that was charges from recurring streams (bills and subscriptions). */
  recurringCents: number;
  /** spentCents − recurringCents: what the baseline compares. */
  everydayCents: number;
  baselineWeeks: number;
  /** Weekly average of everyday spending (recurring charges left out), so a rent week isn't a swing. */
  baselineCents: number | null;
  /** Everyday spending this week against baselineCents. */
  /** Null under 2 weeks of history: too little to call anything usual. */
  vsBaseline: { deltaCents: number; pct: number } | null;
  byCategory: CategoryFact[];
  topMerchants: { merchant: string; cents: number; count: number; usualCount: number | null }[];
  largest: { merchant: string; category: string | null; label: string; cents: number; date: string; categoryMedianCents: number | null } | null;
  subscriptions: {
    newStreams: { name: string; cents: number; date: string }[];
    priceChanges: { name: string; fromCents: number; toCents: number; date: string }[];
    wentQuiet: { name: string; lastDate: string }[];
    review: { name: string; cents: number | null }[];
  };
  income: { totalCents: number; sources: { source: string; cents: number; date: string }[] };
  /** Sunday to Sunday from balance_snapshots; market moves kept apart from cash and cards. */
  netWorthChange: { fromDate: string; toDate: string; cashCreditCents: number; investmentsCents: number } | null;
  /** The week after the recap's week. Card dues carry no amount: that's a balance tied to a card. */
  comingUp: { bills: { name: string; cents: number; date: string }[]; billsTotalCents: number; cardDues: { card: string; date: string }[] };
  notes: string[];
};

/** Kept in step with pending_ai_merchants (migration 009). */
const P2P: [RegExp, string][] = [
  [/zelle/i, "Zelle"],
  [/venmo/i, "Venmo"],
  [/cash ?app/i, "Cash App"],
  [/paypal|\bpp ?\*/i, "PayPal"],
  [/apple cash/i, "Apple Cash"],
  [/\bwire (?:to|from|in|out|transfer|type)\b/i, "wire"],
];

/** "Zelle", "Venmo"…: the person-to-person service a text mentions, or null. Their payees are people. */
export function personToPersonService(text: string): string | null {
  return P2P.find(([re]) => re.test(text))?.[1] ?? null;
}

const transferLabel = (service: string) => `${/^[aeiou]/i.test(service) ? "an" : "a"} ${service} transfer`;

function titleCase(text: string): string {
  return text.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/**
 * The name a transaction is shown under in a recap. Person-to-person payments often carry the other
 * person's name ("ZELLE FROM J DOE"), so unless I've given the source an alias they become
 * "a Zelle transfer": other people's names never leave the app (plan: Privacy).
 */
export function sourceName(tx: FinTx, aliases: Map<string, string>): string {
  const alias = tx.merchantKey ? aliases.get(tx.merchantKey) : undefined;
  if (alias) return alias;
  const service = personToPersonService(tx.merchantName ?? "");
  if (tx.merchantName && !service) return tx.merchantName;
  const mentioned = service ?? personToPersonService(`${tx.name ?? ""} ${tx.merchantKey ?? ""}`);
  if (mentioned) return transferLabel(mentioned);
  return tx.name ? titleCase(tx.name) : "Unknown";
}

/** The same rule for a recurring stream: rent paid by Zelle is a bill whose description names the landlord. */
function streamSourceName(stream: FinStream, aliases: Map<string, string>): string {
  const key = merchantKey(stream.merchantName ?? stream.description);
  const alias = key ? aliases.get(key) : undefined;
  if (alias) return alias;
  const label = streamLabel(stream);
  const service = personToPersonService(label);
  return service ? transferLabel(service) : label;
}

const pct = (delta: number, base: number) => Math.round((delta / base) * 100);

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/** Last known charge on or before `date`: the stream's own rows first, else Plaid's last date if it's that old. */
function lastChargeAsOf(stream: FinStream, charges: FinTx[], date: string): string | null {
  const seen = charges.filter((c) => c.date <= date).at(-1)?.date;
  if (seen) return seen;
  return stream.lastDate && stream.lastDate <= date ? stream.lastDate : null;
}

export function recapFacts(input: RecapInput, weekStart: string): RecapFacts {
  if (isoDayFromDateKey(weekStart) !== 0) throw new Error(`recapFacts: week must start on a Monday, got ${weekStart}`);
  const weekEnd = addDateKeyDays(weekStart, 6);
  const inRange = (t: FinTx, from: string, to: string) => dayOf(t) >= from && dayOf(t) <= to;

  const classifier = makeClassifier(input.txs, input.accounts);
  const spending = input.txs.filter((t) => classifier.isSpending(t));
  const week = spending.filter((t) => inRange(t, weekStart, weekEnd));
  const spentCents = week.reduce((sum, t) => sum + t.amountCents, 0);
  // Monthly bills land in one week of four; leaving them out of every comparison keeps the rent week
  // from reading as a swing and the other three from reading as quiet (as usualDailySpendCents does).
  const recurringIds = new Set(input.streams.flatMap((s) => s.transactionIds));
  const everyday = (rows: FinTx[]) => rows.filter((t) => !recurringIds.has(t.id));
  const recurringCents = spentCents - everyday(week).reduce((sum, t) => sum + t.amountCents, 0);
  const everydayCents = spentCents - recurringCents;

  // Baseline: up to 8 earlier weeks, counting a week once history reaches into it (as weekPace does).
  const earliest = input.historyStart ?? input.txs.reduce<string | null>((min, t) => (min === null || dayOf(t) < min ? dayOf(t) : min), null);
  let baselineWeeks = 0;
  while (baselineWeeks < BASELINE_WEEKS && earliest !== null && addDateKeyDays(weekStart, -7 * baselineWeeks - 1) >= earliest) baselineWeeks++;
  const baselineFrom = addDateKeyDays(weekStart, -7 * baselineWeeks);
  const before = spending.filter((t) => inRange(t, baselineFrom, addDateKeyDays(weekStart, -1)));
  const everydayBefore = everyday(before);
  const average = (total: number) => (baselineWeeks > 0 ? Math.round(total / baselineWeeks) : null);
  const baselineCents = average(everydayBefore.reduce((sum, t) => sum + t.amountCents, 0));
  const vsBaseline =
    baselineWeeks >= COMPARE_MIN_WEEKS && baselineCents
      ? { deltaCents: everydayCents - baselineCents, pct: pct(everydayCents - baselineCents, baselineCents) }
      : null;

  const sumBy = (rows: FinTx[], key: (t: FinTx) => string) => {
    const totals = new Map<string, number>();
    for (const t of rows) totals.set(key(t), (totals.get(key(t)) ?? 0) + t.amountCents);
    return totals;
  };
  const categoryOf = (t: FinTx) => t.category ?? "UNCATEGORIZED";
  const weekByCat = sumBy(everyday(week), categoryOf);
  const baseByCat = sumBy(everydayBefore, categoryOf);
  const byCategory: CategoryFact[] = [...new Set([...weekByCat.keys(), ...baseByCat.keys()])]
    .map((category) => {
      const cents = weekByCat.get(category) ?? 0;
      const base = average(baseByCat.get(category) ?? 0);
      return {
        category,
        label: categoryLabel(category === "UNCATEGORIZED" ? null : category),
        cents,
        baselineCents: base,
        deltaCents: base === null ? null : cents - base,
        pct: base ? pct(cents - base, base) : null,
      };
    })
    .filter((c) => c.cents !== 0 || (c.baselineCents ?? 0) !== 0)
    .sort((a, b) => b.cents - a.cents || (b.baselineCents ?? 0) - (a.baselineCents ?? 0) || a.category.localeCompare(b.category));

  const merchantOf = (t: FinTx) => t.merchantKey ?? sourceName(t, input.aliases);
  const names = new Map(week.map((t) => [merchantOf(t), sourceName(t, input.aliases)]));
  const charges = (rows: FinTx[], key: string) => rows.filter((t) => merchantOf(t) === key && t.amountCents > 0).length;
  const topMerchants = [...sumBy(week, merchantOf)]
    .filter(([, cents]) => cents > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, TOP_MERCHANTS)
    .map(([key, cents]) => ({
      merchant: names.get(key)!,
      cents,
      count: charges(week, key),
      usualCount: baselineWeeks > 0 ? Math.round((charges(before, key) / baselineWeeks) * 10) / 10 : null,
    }));

  const biggest = week
    .filter((t) => t.amountCents > 0)
    .sort((a, b) => b.amountCents - a.amountCents || dayOf(a).localeCompare(dayOf(b)))[0];
  let largest: RecapFacts["largest"] = null;
  if (biggest) {
    const samples = before.filter((t) => t.category === biggest.category && t.amountCents > 0).map((t) => t.amountCents);
    largest = {
      merchant: sourceName(biggest, input.aliases),
      category: biggest.category,
      label: categoryLabel(biggest.category),
      cents: biggest.amountCents,
      date: dayOf(biggest),
      categoryMedianCents: samples.length >= MEDIAN_MIN_SAMPLES ? median(samples) : null,
    };
  }

  const txById = new Map(input.txs.map((t) => [t.id, t]));
  const subscriptions: RecapFacts["subscriptions"] = { newStreams: [], priceChanges: [], wentQuiet: [], review: [] };
  for (const stream of input.streams.filter(isBillStream)) {
    const name = streamSourceName(stream, input.aliases);
    const asOfWeekEnd = streamCharges(stream, txById).filter((c) => c.date <= weekEnd);
    const first = asOfWeekEnd[0];
    if (first && first.date >= weekStart) subscriptions.newStreams.push({ name, cents: first.amountCents, date: first.date });
    const change = priceIncrease(asOfWeekEnd);
    if (change && change.date >= weekStart) subscriptions.priceChanges.push({ name, ...change });
    const quietAt = (date: string) => {
      const last = lastChargeAsOf(stream, asOfWeekEnd, date);
      return last !== null && isQuiet({ ...stream, lastDate: last }, date);
    };
    const lastByEnd = lastChargeAsOf(stream, asOfWeekEnd, weekEnd);
    if (lastByEnd && quietAt(weekEnd) && !quietAt(addDateKeyDays(weekStart, -1))) subscriptions.wentQuiet.push({ name, lastDate: lastByEnd });
    if (stream.userStatus === "review" && !isQuiet(stream, weekEnd)) subscriptions.review.push({ name, cents: stream.lastCents });
  }

  const incomeRows = input.txs.filter((t) => classifier.isIncome(t) && inRange(t, weekStart, weekEnd));
  const bySource = new Map<string, { source: string; cents: number; date: string }>();
  for (const t of incomeRows) {
    const source = sourceName(t, input.aliases);
    const entry = bySource.get(source) ?? { source, cents: 0, date: dayOf(t) };
    entry.cents += -t.amountCents;
    if (dayOf(t) > entry.date) entry.date = dayOf(t);
    bySource.set(source, entry);
  }
  const sources = [...bySource.values()].sort((a, b) => b.cents - a.cents || a.source.localeCompare(b.source));

  const nextStart = addDateKeyDays(weekEnd, 1);
  const nextEnd = addDateKeyDays(weekEnd, 7);
  const streamNames = new Map(input.streams.map((s) => [s.id, streamSourceName(s, input.aliases)]));
  const bills = committedBills(input.streams, nextStart, 6).map((b) => ({ name: streamNames.get(b.streamId)!, cents: b.amountCents, date: b.date }));
  const accountById = new Map(input.accounts.map((a) => [a.id, a]));
  const cardDues = input.liabilities
    .filter((l) => {
      if (!l.nextPaymentDueDate || l.nextPaymentDueDate < nextStart || l.nextPaymentDueDate > nextEnd) return false;
      const paid = l.lastPaymentDate && l.lastStatementIssueDate && l.lastPaymentDate >= l.lastStatementIssueDate;
      return !paid && (l.lastStatementBalanceCents ?? 0) > 0 && accountById.has(l.accountId);
    })
    .map((l) => ({ card: shortInstitution(accountById.get(l.accountId)!.institution), date: l.nextPaymentDueDate! }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.card.localeCompare(b.card));

  const notes: string[] = [];
  // Sentences, so the template and the model can use them as they are.
  if (baselineWeeks === 0) notes.push("This is the first week of history, so there's nothing to compare with yet.");
  else if (baselineWeeks < BASELINE_WEEKS) notes.push(`Usual amounts are based on ${baselineWeeks} week${baselineWeeks === 1 ? "" : "s"} so far.`);
  notes.push(...input.notes);

  return {
    weekStart,
    weekEnd,
    spentCents,
    recurringCents,
    everydayCents,
    baselineWeeks,
    baselineCents,
    vsBaseline,
    byCategory,
    topMerchants,
    largest,
    subscriptions,
    income: { totalCents: sources.reduce((sum, s) => sum + s.cents, 0), sources },
    netWorthChange: netWorthChange(input, addDateKeyDays(weekStart, -1), weekEnd),
    comingUp: { bills, billsTotalCents: bills.reduce((sum, b) => sum + b.cents, 0), cardDues },
    notes,
  };
}

/** Sunday-to-Sunday change over the shown accounts that have a snapshot on both dates. */
function netWorthChange(input: RecapInput, fromDate: string, toDate: string): RecapFacts["netWorthChange"] {
  const shown = new Map(input.accounts.filter((a) => !a.hidden).map((a) => [a.id, a]));
  const on = (date: string) => new Map(input.snapshots.filter((s) => s.date === date && shown.has(s.accountId)).map((s) => [s.accountId, s]));
  const from = on(fromDate);
  const to = on(toDate);
  const both = [...from.keys()].filter((id) => to.has(id));
  if (both.length === 0) return null;

  const split = (rows: Map<string, SnapshotPoint>) => {
    let cashCredit = 0;
    let investments = 0;
    for (const id of both) {
      const s = rows.get(id)!;
      switch (shown.get(id)!.type) {
        case "depository":
          cashCredit += s.availableCents ?? s.currentCents ?? 0;
          break;
        case "credit":
        case "loan":
          cashCredit -= s.currentCents ?? 0;
          break;
        case "investment":
          investments += s.currentCents ?? 0;
          break;
      }
    }
    return { cashCredit, investments };
  };
  const a = split(from);
  const b = split(to);
  return { fromDate, toDate, cashCreditCents: b.cashCredit - a.cashCredit, investmentsCents: b.investments - a.investments };
}
