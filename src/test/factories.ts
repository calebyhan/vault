import type { FinAccount, FinLiability, FinStream, FinTx } from "@/lib/finance/types";

// Synthetic builders for lib/finance tests (Testing strategy, layer 1). Never real data.

let seq = 0;
const next = (prefix: string) => `${prefix}-${++seq}`;

export function makeAccount(overrides: Partial<FinAccount> = {}): FinAccount {
  return {
    id: next("acct"),
    itemId: "item-1",
    institution: "Chase",
    name: "Checking",
    mask: "2210",
    type: "depository",
    subtype: "checking",
    currentCents: 0,
    availableCents: 0,
    limitCents: null,
    hidden: false,
    isSpendingCash: false,
    ...overrides,
  };
}

export function makeTx(overrides: Partial<FinTx> = {}): FinTx {
  const date = overrides.date ?? "2026-12-01";
  const category = overrides.category === undefined ? "GENERAL_MERCHANDISE" : overrides.category;
  return {
    id: next("tx"),
    accountId: "acct-checking",
    date,
    authorizedDate: date,
    amountCents: 1000,
    pending: false,
    pendingTransactionId: null,
    name: "SYNTHETIC MERCHANT",
    merchantName: "Synthetic Merchant",
    merchantKey: "synthetic merchant",
    category,
    // As the view does it, for a row with no grocery detail.
    spendingGroup: category === "FOOD_AND_DRINK" ? "RESTAURANTS" : (category ?? "UNCATEGORIZED"),
    incomeOverride: null,
    spendingOverride: null,
    createdAt: `${date}T12:00:00Z`,
    ...overrides,
  };
}

export function makeStream(overrides: Partial<FinStream> = {}): FinStream {
  return {
    id: next("stream"),
    accountId: "acct-card",
    direction: "outflow",
    merchantName: "Synthetic Subscription",
    description: "SYNTHETIC SUBSCRIPTION",
    frequency: "MONTHLY",
    averageCents: 999,
    lastCents: 999,
    lastDate: "2026-12-01",
    predictedNextDate: "2027-01-01",
    isActive: true,
    pfcPrimary: "ENTERTAINMENT",
    transactionIds: [],
    userStatus: null,
    ...overrides,
  };
}

export function makeLiability(overrides: Partial<FinLiability> = {}): FinLiability {
  return {
    accountId: "acct-card",
    lastStatementBalanceCents: 0,
    lastStatementIssueDate: null,
    minimumPaymentCents: null,
    nextPaymentDueDate: null,
    lastPaymentCents: null,
    lastPaymentDate: null,
    isOverdue: false,
    ...overrides,
  };
}
