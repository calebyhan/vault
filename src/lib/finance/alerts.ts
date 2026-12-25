import { alertHref } from "@/lib/notifications/alert-links";
import type { AlertType } from "@/lib/notifications/push";
import { addDateKeyDays, dateKeyDayDiff, safeTimeZone, zonedDateKey } from "@/lib/time-zone";
import { makeClassifier } from "./classify";
import { spentOn } from "./day";
import { cardStatus } from "./net-worth";
import { formatCents } from "./money";
import { priceIncrease, streamCharges, streamLabel } from "./radar";
import { owedOnCards } from "./safe-to-spend";
import type { FinAccount, FinLiability, FinSettings, FinStream, FinTx } from "./types";

// Alert triggers (plan: Push alerts). Pure: returns what should exist; the notifications tick
// inserts them (the unique dedupe key makes each fire once) and decides about pushing.
// Only recent activity can alert, so the 2-year backfill never floods the inbox.

/** A charge alerts only if vault stored it in the last 3 days and it's dated within the last week. */
const ARRIVAL_WINDOW_MS = 72 * 3_600_000;
const DATE_WINDOW_DAYS = 7;
const DUE_WITHIN_DAYS = 3;
const CLOSE_WITHIN_DAYS = 5;
const DUPLICATE_WITHIN_DAYS = 1;
const MEDIAN_MIN_SAMPLES = 5;
const MEDIAN_LOOKBACK_DAYS = 56;

export type AlertCandidate = {
  type: Exclude<AlertType, "connection_broken" | "weekly_recap">;
  dedupeKey: string;
  title: string;
  body: string;
  url: string;
  payload: Record<string, unknown>;
};

export type AlertInput = {
  accounts: FinAccount[];
  txs: FinTx[];
  streams: FinStream[];
  liabilities: FinLiability[];
  settings: FinSettings;
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "today", "tomorrow", "Monday" within the week, else "Dec 21". */
export function dayPhrase(date: string, today: string): string {
  const ahead = dateKeyDayDiff(today, date);
  if (ahead === 0) return "today";
  if (ahead === 1) return "tomorrow";
  const d = new Date(`${date}T12:00:00Z`);
  if (ahead > 1 && ahead < 7) return WEEKDAYS[d.getUTCDay()];
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

const money = (cents: number) => formatCents(cents, { dollars: true });
const accountLabel = (a: FinAccount | undefined) => (a ? [a.name, a.mask].filter(Boolean).join(" ") : "an account");
const merchantOf = (t: FinTx) => t.merchantName ?? t.name ?? "an unknown merchant";
/** The id that survives pending → posted, so one charge has one key. */
const rootId = (t: FinTx) => t.pendingTransactionId ?? t.id;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function findAlerts(input: AlertInput, now: Date): AlertCandidate[] {
  const { accounts, txs, streams, liabilities, settings } = input;
  const today = zonedDateKey(now, safeTimeZone(settings.timeZone, "America/New_York"));
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  // Each alert's link comes from its type and payload (alertHref), added once at the end.
  const alerts: Omit<AlertCandidate, "url">[] = [];

  // Statement due: within 3 days and not paid since the statement, or overdue.
  for (const l of liabilities) {
    const card = accountById.get(l.accountId);
    const status = card ? cardStatus(card, 0, l, today, settings.utilizationAlertPct).statement : null;
    if (status?.kind === "overdue") {
      alerts.push({
        type: "statement_due",
        dedupeKey: `${l.accountId}:${l.nextPaymentDueDate ?? "overdue"}`,
        title: `${accountLabel(card)} is overdue`,
        body: "The card's payment is past due. Pay it to stop late fees.",
        payload: { accountId: l.accountId, dueDate: l.nextPaymentDueDate },
      });
    } else if (status?.kind === "due") {
      const ahead = dateKeyDayDiff(today, status.dueDate);
      if (ahead < 0 || ahead > DUE_WITHIN_DAYS) continue;
      alerts.push({
        type: "statement_due",
        dedupeKey: `${l.accountId}:${status.dueDate}`,
        title: `${accountLabel(card)}: ${money(status.amountCents)} due ${dayPhrase(status.dueDate, today)}`,
        body: `The statement balance is due ${dayPhrase(status.dueDate, today)} and no payment has posted since the statement.`,
        payload: { accountId: l.accountId, dueDate: status.dueDate, amountCents: status.amountCents },
      });
    }
  }

  // High utilization: over the threshold with the estimated statement close within 5 days.
  const owed = new Map(owedOnCards(accounts, txs).map((c) => [c.accountId, c.owedCents]));
  for (const l of liabilities) {
    const card = accountById.get(l.accountId);
    if (!card) continue;
    const status = cardStatus(card, owed.get(card.id) ?? 0, l, today, settings.utilizationAlertPct);
    if (!status.warn || !status.statementCloses || dateKeyDayDiff(today, status.statementCloses) > CLOSE_WITHIN_DAYS) continue;
    alerts.push({
      type: "high_utilization",
      dedupeKey: `${card.id}:${status.statementCloses.slice(0, 7)}`,
      title: `${accountLabel(card)} is at ${status.utilizationPct}% with the statement closing ${dayPhrase(status.statementCloses, today)}`,
      body: `${money(owed.get(card.id) ?? 0)} of ${money(card.limitCents ?? 0)} used. Paying some down before it closes keeps the reported utilization lower.`,
      payload: { accountId: card.id, utilizationPct: status.utilizationPct, closes: status.statementCloses },
    });
  }

  // Price increase: a stream's newest charge, within the last week, over 3% above the one before.
  const txById = new Map(txs.map((t) => [t.id, t]));
  const recentFrom = addDateKeyDays(today, -DATE_WINDOW_DAYS);
  for (const stream of streams) {
    if (stream.direction !== "outflow") continue;
    const change = priceIncrease(streamCharges(stream, txById));
    if (!change || change.date < recentFrom) continue;
    const label = streamLabel(stream);
    alerts.push({
      type: "price_increase",
      dedupeKey: `${stream.id}:${change.date}`,
      title: `${label} went up to ${money(change.toCents)}`,
      body: `From ${money(change.fromCents)}, charged ${dayPhrase(change.date, today)} to ${accountLabel(stream.accountId ? accountById.get(stream.accountId) : undefined)}.`,
      payload: { streamId: stream.id, ...change },
    });
  }

  // Large charge and possible duplicate: recent spending only.
  const classifier = makeClassifier(txs, accounts);
  const charges = txs.filter((t) => t.amountCents > 0 && classifier.isSpending(t));
  const isRecent = (t: FinTx) => now.getTime() - Date.parse(t.createdAt) <= ARRIVAL_WINDOW_MS && t.date >= recentFrom;
  const medianFrom = addDateKeyDays(today, -MEDIAN_LOOKBACK_DAYS);

  for (const t of charges.filter(isRecent)) {
    const history = charges.filter((h) => h.id !== t.id && h.category === t.category && h.date >= medianFrom).map((h) => h.amountCents);
    const overMedian = history.length >= MEDIAN_MIN_SAMPLES && t.amountCents > settings.largeChargeMedianMultiple * median(history);
    if (t.amountCents <= settings.largeChargeCents && !overMedian) continue;
    alerts.push({
      type: "large_charge",
      dedupeKey: rootId(t),
      title: `${money(t.amountCents)} at ${merchantOf(t)}`,
      body: `On ${accountLabel(accountById.get(t.accountId))}, ${dayPhrase(t.date, today)}${t.pending ? ", still pending" : ""}.`,
      payload: { transactionId: rootId(t), amountCents: t.amountCents, overMedian },
    });
  }

  const sorted = [...charges].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const [a, b] = [sorted[i], sorted[j]];
      if (dateKeyDayDiff(a.date, b.date) > DUPLICATE_WITHIN_DAYS) break;
      if (!a.merchantKey || a.merchantKey !== b.merchantKey || a.amountCents !== b.amountCents || !isRecent(b)) continue;
      const days = [spentOn(a), spentOn(b)].sort();
      alerts.push({
        type: "possible_duplicate",
        dedupeKey: `${rootId(a)}:${rootId(b)}`,
        title: `${merchantOf(b)} charged ${money(b.amountCents)} twice`,
        body: `${dayPhrase(a.date, today)} and ${dayPhrase(b.date, today)} on ${accountLabel(accountById.get(b.accountId))}. Worth a look if you only bought once.`,
        // The merchant and both days, as Activity dates them, open it with the two charges side by side.
        payload: { transactionIds: [rootId(a), rootId(b)], amountCents: b.amountCents, merchantKey: a.merchantKey, from: days[0], to: days[1] },
      });
    }
  }

  return alerts.map((a) => ({ ...a, url: alertHref(a.type, a.payload) }));
}
