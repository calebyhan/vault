// The rows lib/finance works on, already converted at the query boundary (lib/queries):
// every amount is integer cents, every date a YYYY-MM-DD string. Amounts keep Plaid's sign
// on transactions (positive = money out). Pure data; no Supabase types leak in here.

export type AccountType = "depository" | "credit" | "loan" | "investment" | "other";

export type FinAccount = {
  id: string;
  itemId: string;
  institution: string;
  name: string;
  mask: string | null;
  type: AccountType;
  subtype: string | null;
  currentCents: number | null;
  availableCents: number | null;
  limitCents: number | null;
  hidden: boolean;
  isSpendingCash: boolean;
};

export type FinTx = {
  id: string;
  accountId: string;
  date: string;
  authorizedDate: string | null;
  amountCents: number;
  pending: boolean;
  /** On a posted row: the Plaid id of the pending row it replaced (keeps alert dedupe stable). */
  pendingTransactionId: string | null;
  name: string | null;
  merchantName: string | null;
  merchantKey: string | null;
  /** v_transactions.effective_category: override → rule → AI guess → Plaid's PFC primary. */
  category: string | null;
  /** v_transactions.spending_group: the category, with groceries apart from other food; what Spending totals by. */
  spendingGroup: string;
  incomeOverride: boolean | null;
  spendingOverride: boolean | null;
  /** When vault first stored the row (alerts only look at recent arrivals). */
  createdAt: string;
};

export type Frequency = "WEEKLY" | "BIWEEKLY" | "SEMI_MONTHLY" | "MONTHLY" | "ANNUALLY" | "UNKNOWN";

export type FinStream = {
  id: string;
  accountId: string | null;
  direction: "inflow" | "outflow";
  merchantName: string | null;
  description: string | null;
  frequency: Frequency;
  averageCents: number | null;
  lastCents: number | null;
  lastDate: string | null;
  predictedNextDate: string | null;
  isActive: boolean;
  pfcPrimary: string | null;
  transactionIds: string[];
  userStatus: "keep" | "review" | null;
};

export type FinLiability = {
  accountId: string;
  lastStatementBalanceCents: number | null;
  lastStatementIssueDate: string | null;
  minimumPaymentCents: number | null;
  nextPaymentDueDate: string | null;
  lastPaymentCents: number | null;
  lastPaymentDate: string | null;
  isOverdue: boolean | null;
};

export type FinSettings = {
  bufferCents: number;
  nextIncomeDate: string | null;
  billsHorizonDays: number;
  largeChargeCents: number;
  largeChargeMedianMultiple: number;
  utilizationAlertPct: number;
  timeZone: string;
};

export const DEFAULT_SETTINGS: FinSettings = {
  bufferCents: 20_000,
  nextIncomeDate: null,
  billsHorizonDays: 30,
  largeChargeCents: 25_000,
  largeChargeMedianMultiple: 3,
  utilizationAlertPct: 30,
  timeZone: "America/New_York",
};
