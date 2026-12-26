import type { Classifier, TxKind } from "@/lib/finance/classify";
import { spentOn } from "@/lib/finance/day";
import type { FinTx } from "@/lib/finance/types";
import { weekdayDate } from "@/lib/format/date-key";
import { categoryLabel, TRANSFER_CATEGORIES } from "./categories";

// Activity rows grouped by day (plan: Activity → The list). Pure.

export type ActivityRow = {
  id: string;
  merchant: string;
  detail: string;
  /** Always positive; `inflow` says which way it went (color never does). */
  amountCents: number;
  inflow: boolean;
  pending: boolean;
  /** Where a refund I'm expecting stands, in words; null when I'm not. */
  refund: string | null;
  /** Moves between my own accounts and card payments. */
  muted: boolean;
  /** How it counts now: spending, income or neither. */
  kind: TxKind;
};

export type ActivityDay = { date: string; heading: string; spentCents: number; rows: ActivityRow[] };

export function groupDays(txs: FinTx[], classifier: Classifier, accountLabels: Map<string, string>, refundLabels: Map<string, string> = new Map()): ActivityDay[] {
  const byDay = new Map<string, FinTx[]>();
  for (const t of txs) byDay.set(spentOn(t), [...(byDay.get(spentOn(t)) ?? []), t]);

  return [...byDay.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, rows]) => {
      const sorted = [...rows].sort(
        (a, b) => Math.abs(b.amountCents) - Math.abs(a.amountCents) || Number(a.amountCents < 0) - Number(b.amountCents < 0) || a.id.localeCompare(b.id)
      );
      return {
        date,
        heading: weekdayDate(date),
        spentCents: rows.filter((t) => classifier.isSpending(t)).reduce((sum, t) => sum + t.amountCents, 0),
        rows: sorted.map((t) => {
          const kind = classifier.kind(t);
          const category = kind === "income" && t.category === "TRANSFER_IN" ? "Income" : categoryLabel(t.category);
          const account = accountLabels.get(t.accountId) ?? "Account";
          const merchant = t.merchantName ?? t.name ?? "Unknown";
          const inflow = t.amountCents < 0;
          const amountCents = Math.abs(t.amountCents);
          const detail = `${category}, ${account}`;
          return {
            id: t.id,
            merchant,
            detail,
            amountCents,
            inflow,
            pending: t.pending,
            refund: refundLabels.get(t.id) ?? null,
            muted: kind === "other" && t.category !== null && TRANSFER_CATEGORIES.has(t.category),
            kind,
          };
        }),
      };
    });
}
