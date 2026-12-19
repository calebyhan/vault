import type { SnapshotPoint } from "@/lib/finance/net-worth";
import type { AccountType } from "@/lib/finance/types";

// The account sheet and the holdings sheet (plan: UI and navigation → Accounts). Pure.

/** No chart until there's a month of history: an empty or two-point chart says nothing. */
export const HISTORY_MIN_DAYS = 30;

export type HistoryPoint = { date: string; cents: number };
export type BalanceHistory = { points: HistoryPoint[]; lowCents: number; highCents: number; from: string; to: string };

/** Daily balances for one account: available cash (else current), or what a card or loan owes. */
export function balanceHistory(snapshots: SnapshotPoint[], type: AccountType): BalanceHistory | null {
  const value = (s: SnapshotPoint) => (type === "depository" ? (s.availableCents ?? s.currentCents) : s.currentCents);
  const points = snapshots
    .flatMap((s) => {
      const cents = value(s);
      return cents === null ? [] : [{ date: s.date, cents }];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  if (points.length < HISTORY_MIN_DAYS) return null;
  const values = points.map((p) => p.cents);
  return { points, lowCents: Math.min(...values), highCents: Math.max(...values), from: points[0].date, to: points.at(-1)!.date };
}

/** An SVG path across a width × height box, highest value at the top. */
export function chartPath(points: HistoryPoint[], width: number, height: number): string {
  const values = points.map((p) => p.cents);
  const low = Math.min(...values);
  const span = Math.max(...values) - low;
  const step = points.length > 1 ? width / (points.length - 1) : 0;
  const round = (n: number) => Math.round(n * 10) / 10;
  return points
    .map((p, i) => {
      const y = span === 0 ? height / 2 : height - ((p.cents - low) / span) * height;
      return `${i === 0 ? "M" : "L"}${round(i * step)},${round(y)}`;
    })
    .join(" ");
}

export type HoldingInput = { name: string; ticker: string | null; quantity: number | null; valueCents: number; costBasisCents: number | null; priceAsOf: string | null };
export type HoldingRow = HoldingInput & { gainCents: number | null; gainPct: number | null };
export type HoldingsView = { rows: HoldingRow[]; count: number; totalCents: number; pricesAsOf: string | null };

export function holdingsView(holdings: HoldingInput[]): HoldingsView {
  const rows = holdings
    .map((h) => {
      const gainCents = h.costBasisCents === null ? null : h.valueCents - h.costBasisCents;
      const gainPct = gainCents === null || !h.costBasisCents ? null : Math.round((gainCents / h.costBasisCents) * 1000) / 10;
      return { ...h, gainCents, gainPct };
    })
    .sort((a, b) => b.valueCents - a.valueCents || a.name.localeCompare(b.name));
  const dates = holdings.map((h) => h.priceAsOf).filter((d): d is string => d !== null).sort();
  return { rows, count: rows.length, totalCents: rows.reduce((t, r) => t + r.valueCents, 0), pricesAsOf: dates.at(-1) ?? null };
}

const quantityFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

export function quantityLabel(quantity: number | null): string {
  return quantity === null ? "" : quantityFormat.format(quantity);
}
