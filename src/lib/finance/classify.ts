import type { AccountType, FinAccount, FinTx } from "./types";

// What counts as spending and as income (plan: "What counts as spending", "Income"). One shared
// classifier so every feature gives the same answer. Each transaction is exactly one of
// spending, income or other, so the two can never both be true.

export type TxKind = "spending" | "income" | "other";

/** Never spending: money moving between my own accounts, and card or loan payments. */
const NOT_SPENDING = new Set(["TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS"]);
/** Outflows that can be the other half of a move between my own accounts. */
const TRANSFER_OUT_SIDE = new Set(["TRANSFER_OUT", "LOAN_PAYMENTS"]);
const MATCH_WINDOW_DAYS = 3;

const isIncomeCategory = (category: string | null) => category === "INCOME" || (category?.startsWith("INCOME_") ?? false);

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}

/**
 * A TRANSFER_IN is one of my own moves when another linked account has a transfer out (or a card
 * payment) of the same amount within 3 days. Only transfer-like outflows count: a purchase that
 * happens to match money from my parents mustn't cancel it. Each outflow pairs with one inflow,
 * nearest date first.
 */
function ownTransferIds(txs: FinTx[]): Set<string> {
  const inflows = txs
    .filter((t) => t.amountCents < 0 && t.category === "TRANSFER_IN")
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const outflows = txs.filter((t) => t.amountCents > 0 && t.category !== null && TRANSFER_OUT_SIDE.has(t.category));
  const used = new Set<string>();
  const matched = new Set<string>();

  for (const inflow of inflows) {
    let best: FinTx | null = null;
    for (const out of outflows) {
      if (used.has(out.id) || out.accountId === inflow.accountId || out.amountCents !== -inflow.amountCents) continue;
      const gap = Math.abs(dayNumber(out.date) - dayNumber(inflow.date));
      if (gap > MATCH_WINDOW_DAYS) continue;
      if (!best || gap < Math.abs(dayNumber(best.date) - dayNumber(inflow.date))) best = out;
    }
    if (best) {
      used.add(best.id);
      matched.add(inflow.id);
    }
  }
  return matched;
}

export type Classifier = {
  kind(tx: FinTx): TxKind;
  isSpending(tx: FinTx): boolean;
  isIncome(tx: FinTx): boolean;
};

/** Build once per set of rows: own-transfer matching needs to see every transaction. */
export function makeClassifier(txs: FinTx[], accounts: FinAccount[]): Classifier {
  const accountType = new Map<string, AccountType>(accounts.map((a) => [a.id, a.type]));
  const ownTransfers = ownTransferIds(txs);

  const isIncome = (tx: FinTx): boolean => {
    if (tx.incomeOverride !== null) return tx.incomeOverride;
    if (tx.amountCents >= 0 || accountType.get(tx.accountId) === "investment") return false;
    if (isIncomeCategory(tx.category)) return true;
    return tx.category === "TRANSFER_IN" && !ownTransfers.has(tx.id);
  };

  const isSpending = (tx: FinTx): boolean => {
    if (isIncome(tx)) return false;
    if (tx.spendingOverride !== null) return tx.spendingOverride;
    if (accountType.get(tx.accountId) === "investment") return false;
    if (tx.category !== null && (NOT_SPENDING.has(tx.category) || isIncomeCategory(tx.category))) return false;
    return true;
  };

  return {
    isIncome,
    isSpending,
    kind: (tx) => (isIncome(tx) ? "income" : isSpending(tx) ? "spending" : "other"),
  };
}
