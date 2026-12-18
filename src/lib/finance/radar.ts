import { addDateKeyDays } from "@/lib/time-zone";
import { isBillStream, isQuiet, periodsPerYear } from "./cadence";
import type { FinStream, FinTx, Frequency } from "./types";

// The subscription radar (plan: Subscription radar): every active outflow stream with its yearly
// cost and flags. Card payments and transfers aren't subscriptions, so they're left out.

const NEW_WITHIN_DAYS = 45;
const PRICE_UP_RATIO = 1.03;

export type PriceChange = { fromCents: number; toCents: number; date: string };

export type RadarRow = {
  streamId: string;
  accountId: string | null;
  label: string;
  frequency: Frequency;
  lastCents: number | null;
  lastDate: string | null;
  predictedNextDate: string | null;
  yearlyCents: number | null;
  priceUp: PriceChange | null;
  isNew: boolean;
  quiet: boolean;
  userStatus: "keep" | "review" | null;
};

/** The stream's own charges, oldest first. */
export function streamCharges(stream: FinStream, txById: Map<string, FinTx>): FinTx[] {
  return stream.transactionIds
    .map((id) => txById.get(id))
    .filter((t): t is FinTx => t !== undefined && t.amountCents > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** The newest charge, when it's more than 3% above the one before it. */
export function priceIncrease(charges: FinTx[]): PriceChange | null {
  if (charges.length < 2) return null;
  const [previous, newest] = charges.slice(-2);
  return newest.amountCents > previous.amountCents * PRICE_UP_RATIO
    ? { fromCents: previous.amountCents, toCents: newest.amountCents, date: newest.date }
    : null;
}

export function streamLabel(stream: FinStream): string {
  return stream.merchantName ?? stream.description ?? "Recurring charge";
}

export function radar(streams: FinStream[], txs: FinTx[], today: string) {
  const txById = new Map(txs.map((t) => [t.id, t]));
  const newSince = addDateKeyDays(today, -NEW_WITHIN_DAYS);

  const rows: RadarRow[] = streams.filter(isBillStream).map((stream) => {
    const charges = streamCharges(stream, txById);
    const perYear = periodsPerYear(stream.frequency);
    return {
      streamId: stream.id,
      accountId: stream.accountId,
      label: streamLabel(stream),
      frequency: stream.frequency,
      lastCents: stream.lastCents,
      lastDate: stream.lastDate,
      predictedNextDate: stream.predictedNextDate,
      yearlyCents: perYear !== null && stream.averageCents !== null ? stream.averageCents * perYear : null,
      priceUp: priceIncrease(charges),
      isNew: charges.length > 0 && charges[0].date >= newSince,
      quiet: isQuiet(stream, today),
      userStatus: stream.userStatus,
    };
  });

  rows.sort((a, b) => (b.yearlyCents ?? -1) - (a.yearlyCents ?? -1) || a.label.localeCompare(b.label));
  const yearlyTotalCents = rows.filter((r) => !r.quiet).reduce((sum, r) => sum + (r.yearlyCents ?? 0), 0);
  return { rows, yearlyTotalCents, monthlyTotalCents: Math.round(yearlyTotalCents / 12) };
}
