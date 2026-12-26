import type { RefundStatus } from "@/lib/finance/refunds";
import { formatCents } from "@/lib/finance/money";
import { shortDate } from "@/lib/format/date-key";

// A tracked refund in words: under the amount in Activity's list, and in the transaction sheet.

const money = (cents: number) => formatCents(cents, { dollars: true });

export const REFUND_WAITS = [
  { days: 7, label: "Expected within a week" },
  { days: 14, label: "Expected within 2 weeks" },
  { days: 30, label: "Expected within 30 days" },
] as const;

export function refundLabel(status: RefundStatus): string {
  if (status.state === "arrived") return "Refunded";
  return status.state === "overdue" ? "Refund late" : `Refund by ${shortDate(status.expectedBy)}`;
}

export function refundLine({ state, refund, maybe }: RefundStatus): string {
  if (refund) return `${money(refund.cents)} came back ${shortDate(refund.date)}.`;
  if (maybe) return `${money(maybe.cents)} came from ${maybe.name} ${shortDate(maybe.date)}. Was that it?`;
  return state === "overdue" ? "Nothing has arrived yet." : "You’ll get a nudge if nothing arrives by then.";
}
