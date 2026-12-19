import { consentNotice } from "@/lib/finance/consent";
import { cardStatus } from "@/lib/finance/net-worth";
import { formatCents } from "@/lib/finance/money";
import { weekPace } from "@/lib/finance/pace";
import { safeToSpend } from "@/lib/finance/safe-to-spend";
import type { FinAccount } from "@/lib/finance/types";
import { shortDate } from "@/lib/format/date-key";
import { syncedLabel } from "@/lib/format/synced";
import { alertHref } from "@/lib/notifications/alert-links";
import type { FinanceData, FinItem } from "@/lib/queries/finance";
import { addDateKeyDays, dateKeyDayDiff } from "@/lib/time-zone";

// Home, top to bottom (plan: UI and navigation → Home). Pure: turns lib/finance's answers into
// exactly what the page shows, so the page only renders.

export type Banner = { itemId: string; institution: string; text: string; action: "repair" | "add" | "renew" | null };
/** `syncedAt`: the oldest working connection's last sync, the moment `text` describes. */
export type Status = { text: string; syncedAt: string | null; banners: Banner[] };
export type ComingUp = { date: string; label: string; amountCents: number; kind: "bill" | "card" };
/** `href`: where the alert can be acted on; null when that would only be Home again. */
export type AttentionItem = { id: string; type: string; title: string; body: string; createdAt: string; href: string | null };
export type AlertRow = { id: string; type: string; created_at: string; payload: Record<string, unknown> };

export type HomeView =
  | { kind: "first-run" }
  | { kind: "learning"; status: Status; attention: AttentionItem[] }
  | {
      kind: "ready";
      status: Status;
      hero: { headline: string; words: string; state: "comfortable" | "tight" | "short"; mayBeOff: boolean };
      strip: { ticks: number; filled: number; notches: { day: number; label: string }[]; endLabel: string };
      breakdown: {
        cash: { label: string; cents: number }[];
        cards: { label: string; cents: number }[];
        bills: { label: string; date: string; cents: number }[];
        bufferCents: number;
        safeCents: number;
      };
      attention: AttentionItem[];
      comingUp: ComingUp[];
      pace: { text: string; ratio: number | null };
    };

const whole = (cents: number) => formatCents(cents, { dollars: true, whole: true });
const fullLabel = (a: FinAccount | undefined) => (a ? [a.institution, a.name, a.mask].filter(Boolean).join(" ") : "Account");
const shortLabel = (a: FinAccount | undefined) => (a ? [a.name, a.mask].filter(Boolean).join(" ") : "Card");
const needsHistory = (i: FinItem) => i.products.includes("transactions") && !i.historicalUpdateComplete;

/** Most urgent first: broken, then access about to end, then loading history, then new accounts. */
const BANNER_ORDER: Banner["action"][] = ["repair", "renew", null, "add"];

function status(items: FinItem[], now: Date, timeZone: string): Status {
  const banners: Banner[] = [];
  for (const i of items) {
    const consent = consentNotice(i, now, timeZone);
    if (i.status === "needs_repair") banners.push({ itemId: i.id, institution: i.institution, text: `${i.institution} needs reconnecting.`, action: "repair" });
    else if (needsHistory(i)) banners.push({ itemId: i.id, institution: i.institution, text: `Loading 2 years of history from ${i.institution}.`, action: null });
    else if (consent) banners.push({ itemId: i.id, institution: i.institution, text: consent.text, action: "renew" });
    else if (i.newAccountsAvailable) banners.push({ itemId: i.id, institution: i.institution, text: `${i.institution} has a new account to add.`, action: "add" });
  }
  banners.sort((a, b) => BANNER_ORDER.indexOf(a.action) - BANNER_ORDER.indexOf(b.action));
  // A broken connection already has its banner; the line reports the working ones.
  const synced = items.filter((i) => i.status === "ok").map((i) => i.lastSyncedAt);
  const oldest = synced.includes(null) ? null : synced.sort()[0];
  return { text: syncedLabel(oldest, now.getTime(), timeZone), syncedAt: oldest ?? null, banners };
}

function attention(rows: AlertRow[]): AttentionItem[] {
  return [...rows]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((r) => {
      const href = alertHref(r.type, r.payload);
      return {
        id: r.id,
        type: r.type,
        title: String(r.payload.title ?? ""),
        body: String(r.payload.body ?? ""),
        createdAt: r.created_at,
        href: href.startsWith("/home") ? null : href,
      };
    });
}

export function buildHome(data: FinanceData, alertRows: AlertRow[], now: Date): HomeView {
  const items = data.items.filter((i) => i.status !== "revoked");
  if (items.length === 0) return { kind: "first-run" };

  const timeZone = data.settings.timeZone;
  const st = status(items, now, timeZone);
  // A number built on half the data is worse than no number.
  if (items.some(needsHistory)) return { kind: "learning", status: st, attention: attention(alertRows) };

  const sts = safeToSpend(data, now);
  const today = sts.today;
  const accountById = new Map(data.accounts.map((a) => [a.id, a]));
  const horizon = data.settings.billsHorizonDays;

  // Card due dates: money leaves on that day, already counted in "owed on cards".
  const cardDues: ComingUp[] = [];
  for (const l of data.liabilities) {
    const card = accountById.get(l.accountId);
    if (!card) continue;
    const statement = cardStatus(card, 0, l, today, data.settings.utilizationAlertPct).statement;
    if (statement?.kind !== "due") continue;
    const ahead = dateKeyDayDiff(today, statement.dueDate);
    if (ahead < 0 || ahead > horizon) continue;
    cardDues.push({ date: statement.dueDate, label: `${shortLabel(card)} due`, amountCents: statement.amountCents, kind: "card" });
  }
  const comingUp = [...cardDues, ...sts.bills.map((b): ComingUp => ({ date: b.date, label: b.label, amountCents: b.amountCents, kind: "bill" }))].sort(
    (a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label)
  );

  const headline = whole(sts.safeCents);
  let words: string;
  if (sts.state === "short") {
    const by = whole(-sts.safeCents);
    words =
      sts.shortBecause === "cards" || sts.shortBecause === null
        ? `Short by ${by} once the cards are paid.`
        : `Short by ${by} before ${sts.shortBecause.label} on ${shortDate(sts.shortBecause.date)}.`;
  } else if (sts.perDayUntilIncome) {
    const perDay = `${whole(sts.perDayUntilIncome.cents)}/day until ${shortDate(sts.perDayUntilIncome.date)}`;
    words = `Safe to spend. ${perDay}.`;
  } else if (sts.runwayDays === null) {
    words = "Safe to spend.";
  } else if (sts.state === "tight") {
    words = `Safe to spend. Tight: lasts about ${sts.runwayDays} days at your usual pace.`;
  } else {
    words = `Safe to spend. Lasts about ${sts.runwayDays} days.`;
  }

  const filled = sts.state === "short" ? 0 : Math.min(sts.runwayDays ?? horizon, horizon);
  const notches = comingUp
    .map((c) => ({ day: dateKeyDayDiff(today, c.date), label: c.label }))
    .filter((n) => n.day >= 0 && n.day < horizon);

  const pace = weekPace(data.txs, data.accounts, today);
  const paceView =
    pace.usualCents === null
      ? { text: `${whole(pace.spentCents)} spent so far this week.`, ratio: null }
      : {
          text: `${whole(pace.spentCents)} spent so far, usually ${whole(pace.usualCents)} by ${pace.throughDay}.`,
          ratio: pace.usualCents > 0 ? pace.spentCents / pace.usualCents : null,
        };

  return {
    kind: "ready",
    status: st,
    hero: { headline, words, state: sts.state, mayBeOff: st.banners.some((b) => b.action === "repair") },
    strip: { ticks: horizon, filled, notches, endLabel: shortDate(addDateKeyDays(today, horizon - 1)) },
    breakdown: {
      cash: sts.cash.map((c) => ({ label: fullLabel(accountById.get(c.accountId)), cents: c.cents })),
      cards: sts.cards.map((c) => ({ label: fullLabel(accountById.get(c.accountId)), cents: c.owedCents })),
      bills: sts.bills.map((b) => ({ label: b.label, date: b.date, cents: b.amountCents })),
      bufferCents: sts.bufferCents,
      safeCents: sts.safeCents,
    },
    attention: attention(alertRows),
    comingUp,
    pace: paceView,
  };
}
