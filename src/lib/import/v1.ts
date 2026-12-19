import { toCents } from "@/lib/finance/money";
import { merchantKey } from "@/lib/finance/merchant-key";
import { similarMerchants } from "@/lib/finance/similarity-matcher";
import { dateKeyDayDiff } from "@/lib/time-zone";

// The one-time v1 history import (plan: After MVP: v1 history import). v1 recorded no card or
// account, so each row's account is inferred: v1 rows inside Plaid's range are matched to Plaid
// rows (same amount, a date within 3 days, a similar merchant), which shows which account v1 was
// tracking, merchant by merchant. Older rows go to their merchant's account, else to the clear
// majority account; rows that can't be placed are skipped, never guessed. Only rows older than
// their account's earliest Plaid transaction are imported, so nothing overlaps.

/** A row of v1's transactions table. v1 stored every amount as positive dollars. */
export type V1Row = {
  id: number;
  date: string;
  merchant: string;
  amount: number;
  category: string;
  transaction_type: string;
  raw_description: string | null;
  original_currency: string | null;
  usd_amount: number | null;
};

export type V1Tx = {
  v1Id: number;
  date: string;
  /** Plaid's sign: positive is money out. */
  amountCents: number;
  merchantName: string;
  name: string;
  merchantKey: string | null;
  pfcPrimary: string | null;
  pfcDetailed: string | null;
  /** MEDIUM where v1's category maps cleanly; UNKNOWN for v1's "Other", so AI categorization takes it. */
  pfcConfidence: "MEDIUM" | "UNKNOWN";
};

export type PlaidTx = { accountId: string; date: string; amountCents: number; merchantKey: string | null };

const CATEGORIES: Record<string, [string, string | null]> = {
  Dining: ["FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT"],
  Groceries: ["FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES"],
  Gas: ["TRANSPORTATION", "TRANSPORTATION_GAS"],
  Transportation: ["TRANSPORTATION", null],
  Travel: ["TRAVEL", null],
  Entertainment: ["ENTERTAINMENT", null],
  Shopping: ["GENERAL_MERCHANDISE", null],
  Healthcare: ["MEDICAL", null],
  Subscriptions: ["GENERAL_SERVICES", null],
  "Home & Garden": ["HOME_IMPROVEMENT", null],
  "Bills & Utilities": ["RENT_AND_UTILITIES", null],
  "Personal Care": ["PERSONAL_CARE", null],
};

const EARLIEST_PLAUSIBLE = "2010-01-01";
const MATCH_DAYS = 3;
const MIN_MATCHES = 10;
const MAJORITY = 0.6;

export function normalizeV1(rows: V1Row[]) {
  const skipped = { transfers: 0, badDates: 0, zero: 0 };
  const txs: V1Tx[] = [];
  for (const r of rows) {
    // Transfers were stored without a direction; guessing would make balances and income wrong.
    if (r.transaction_type === "transfer") {
      skipped.transfers++;
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || r.date < EARLIEST_PLAUSIBLE) {
      skipped.badDates++;
      continue;
    }
    const cents = Math.abs(toCents(r.usd_amount ?? r.amount) ?? 0);
    if (cents === 0) {
      skipped.zero++;
      continue;
    }
    const income = r.transaction_type === "income";
    const [pfcPrimary, pfcDetailed] = income ? ["INCOME", null] : (CATEGORIES[r.category] ?? [null, null]);
    txs.push({
      v1Id: r.id,
      date: r.date,
      amountCents: income ? -cents : cents,
      merchantName: r.merchant,
      name: r.raw_description ?? r.merchant,
      merchantKey: merchantKey(r.merchant),
      pfcPrimary,
      pfcDetailed,
      pfcConfidence: pfcPrimary ? "MEDIUM" : "UNKNOWN",
    });
  }
  return { txs, skipped };
}

const sameMerchant = (a: string | null, b: string | null) => a !== null && b !== null && (a === b || similarMerchants(a, [b]).length > 0);

/** Match v1 rows inside Plaid's range to Plaid rows, and see which account each merchant belongs to. */
export function inferAccounts(v1: V1Tx[], plaid: PlaidTx[]) {
  const plaidStart = plaid.reduce<string | null>((min, p) => (min === null || p.date < min ? p.date : min), null);
  const overlap = plaidStart === null ? [] : v1.filter((t) => t.date >= plaidStart).sort((a, b) => a.date.localeCompare(b.date));
  const used = new Set<number>();
  const votes = new Map<string, Map<string, number>>();
  const perAccount = new Map<string, number>();
  let matched = 0;

  for (const t of overlap) {
    let best: number | null = null;
    plaid.forEach((p, i) => {
      if (used.has(i) || p.amountCents !== t.amountCents) return;
      const gap = Math.abs(dateKeyDayDiff(p.date, t.date));
      if (gap > MATCH_DAYS || !sameMerchant(t.merchantKey, p.merchantKey)) return;
      if (best === null || gap < Math.abs(dateKeyDayDiff(plaid[best].date, t.date))) best = i;
    });
    if (best === null) continue;
    used.add(best);
    matched++;
    const account = plaid[best].accountId;
    perAccount.set(account, (perAccount.get(account) ?? 0) + 1);
    if (t.merchantKey) {
      const tally = votes.get(t.merchantKey) ?? new Map<string, number>();
      tally.set(account, (tally.get(account) ?? 0) + 1);
      votes.set(t.merchantKey, tally);
    }
  }

  const top = (tally: Map<string, number>) => [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const byMerchant = new Map([...votes].map(([key, tally]) => [key, top(tally)[0]]));
  const lead = perAccount.size ? top(perAccount) : null;
  const dominant = lead && matched >= MIN_MATCHES && lead[1] / matched >= MAJORITY ? { accountId: lead[0], share: Math.round((lead[1] / matched) * 100) / 100 } : null;
  return { overlap: overlap.length, matched, byMerchant, dominant };
}

export type PlannedRow = V1Tx & { accountId: string };
export type ImportSummary = {
  overlap: number;
  matched: number;
  dominant: { accountId: string; share: number } | null;
  imported: number;
  alreadyInPlaid: number;
  unassigned: number;
  byAccount: Map<string, { count: number; from: string; to: string }>;
};

export function planImport(v1: V1Tx[], plaid: PlaidTx[]): { rows: PlannedRow[]; summary: ImportSummary } {
  const inference = inferAccounts(v1, plaid);
  const firstPlaid = new Map<string, string>();
  for (const p of plaid) if (!firstPlaid.has(p.accountId) || p.date < firstPlaid.get(p.accountId)!) firstPlaid.set(p.accountId, p.date);

  const rows: PlannedRow[] = [];
  let alreadyInPlaid = 0;
  let unassigned = 0;
  for (const t of [...v1].sort((a, b) => a.date.localeCompare(b.date) || a.v1Id - b.v1Id)) {
    const accountId = (t.merchantKey && inference.byMerchant.get(t.merchantKey)) || inference.dominant?.accountId;
    if (!accountId) {
      unassigned++;
      continue;
    }
    if (t.date >= firstPlaid.get(accountId)!) {
      alreadyInPlaid++;
      continue;
    }
    rows.push({ ...t, accountId });
  }

  const byAccount = new Map<string, { count: number; from: string; to: string }>();
  for (const r of rows) {
    const entry = byAccount.get(r.accountId) ?? { count: 0, from: r.date, to: r.date };
    entry.count++;
    entry.to = r.date;
    byAccount.set(r.accountId, entry);
  }
  return {
    rows,
    summary: { overlap: inference.overlap, matched: inference.matched, dominant: inference.dominant, imported: rows.length, alreadyInPlaid, unassigned, byAccount },
  };
}
