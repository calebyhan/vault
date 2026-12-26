import { formatCents } from "./money";
import type { AlertCandidate } from "./alerts";
import { dayPhrase } from "./alerts";
import { spentOn } from "./day";
import { alertHref } from "@/lib/notifications/alert-links";
import type { FinTx } from "./types";

// Refund tracking (plan: Refund tracker). I mark a charge with the day I expect the money back by;
// everything else is worked out from the transactions, so a refund that turns up settles it with
// nothing to update. Only a sure match settles: the same merchant and the same amount. Anything
// less is offered as a question, because one merchant can have many orders on the go.

export type TrackedCharge = {
  tx: FinTx;
  expectedBy: string;
  /** The Plaid id that survives pending → posted, as every charge alert is keyed. */
  alertId: string;
};
export type Credit = { name: string; cents: number; date: string };
export type RefundStatus = {
  state: "waiting" | "overdue" | "arrived";
  expectedBy: string;
  refund: Credit | null;
  /** A credit that could be it: part of the amount, or the amount under another name. */
  maybe: Credit | null;
};

const TRANSFERS = new Set(["TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS"]);
const isIncome = (t: FinTx) => t.incomeOverride === true || t.category === "INCOME" || (t.category?.startsWith("INCOME_") ?? false);
const nameOf = (t: FinTx) => t.merchantName ?? t.name ?? "an unknown merchant";
const toCredit = (t: FinTx): Credit => ({ name: nameOf(t), cents: -t.amountCents, date: spentOn(t) });
const byDay = (a: FinTx, b: FinTx) => spentOn(a).localeCompare(spentOn(b)) || a.id.localeCompare(b.id);

/** `inflows`: money in on any spending account. Keyed by the charge's id. */
export function refundStatuses(tracked: TrackedCharge[], inflows: FinTx[], today: string): Map<string, RefundStatus> {
  const credits = inflows.filter((t) => t.amountCents < 0 && t.incomeOverride !== true && !TRANSFERS.has(t.category ?? "")).sort(byDay);
  const sameMerchant = (charge: FinTx, credit: FinTx) => charge.merchantKey !== null && charge.merchantKey === credit.merchantKey;
  const after = (charge: FinTx, credit: FinTx) => spentOn(credit) >= spentOn(charge);

  // Sure matches first, across every charge, so a refund that settles one is never offered to another.
  const used = new Set<string>();
  const settled = new Map<string, FinTx>();
  for (const { tx } of [...tracked].sort((a, b) => byDay(a.tx, b.tx))) {
    const refund = credits.find((c) => !used.has(c.id) && after(tx, c) && sameMerchant(tx, c) && c.amountCents === -tx.amountCents);
    if (!refund) continue;
    used.add(refund.id);
    settled.set(tx.id, refund);
  }

  return new Map(
    tracked.map(({ tx, expectedBy }): [string, RefundStatus] => {
      const refund = settled.get(tx.id);
      if (refund) return [tx.id, { state: "arrived", expectedBy, refund: toCredit(refund), maybe: null }];
      const open = credits.filter((c) => !used.has(c.id) && after(tx, c) && !isIncome(c));
      const maybe = open.findLast((c) => c.amountCents === -tx.amountCents) ?? open.findLast((c) => sameMerchant(tx, c));
      return [tx.id, { state: today > expectedBy ? "overdue" : "waiting", expectedBy, refund: null, maybe: maybe ? toCredit(maybe) : null }];
    })
  );
}

const money = (cents: number) => formatCents(cents, { dollars: true });

/** One nudge per charge and date: a later date can nudge again. */
export function refundAlerts(tracked: TrackedCharge[], statuses: Map<string, RefundStatus>, today: string): AlertCandidate[] {
  return tracked.flatMap(({ tx, expectedBy, alertId }) => {
    const status = statuses.get(tx.id);
    if (status?.state !== "overdue") return [];
    const { maybe } = status;
    const hint = maybe ? ` ${money(maybe.cents)} came from ${maybe.name} ${dayPhrase(maybe.date, today)}: if that was it, you can stop waiting.` : "";
    const payload = { transactionId: alertId, amountCents: tx.amountCents, expectedBy };
    return [
      {
        type: "refund_overdue" as const,
        dedupeKey: `${alertId}:${expectedBy}`,
        title: `No refund from ${nameOf(tx)} yet`,
        body: `You expected ${money(tx.amountCents)} back by ${dayPhrase(expectedBy, today)}.${hint}`,
        url: alertHref("refund_overdue", payload),
        payload,
      },
    ];
  });
}
