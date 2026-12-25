import type { FinAccount, FinLiability, FinSettings, FinStream, FinTx } from "@/lib/finance/types";
import { DEFAULT_SETTINGS } from "@/lib/finance/types";
import { makeAccount, makeLiability, makeStream, makeTx } from "./factories";

// "A college student's two months" (Testing strategy): the one synthetic scenario that finance
// tests, recap tests, the database seed and the E2E seed all derive from. Every name and amount is
// made up. It runs Mon Oct 19 → Fri Dec 18, 2026; "now" is Fri Dec 18, noon in New York.

export const SCENARIO_NOW = new Date("2026-12-18T17:00:00Z");

export const IDS = {
  checking: "acct-checking",
  savings: "acct-savings",
  amex: "acct-amex",
  freedom: "acct-freedom",
  brokerage: "acct-brokerage",
  spotify: "stream-spotify",
  phone: "stream-phone",
  gym: "stream-gym",
  notion: "stream-notion",
  amexPayment: "stream-amex-payment",
  parents: "stream-parents",
} as const;

const day = (iso: string, offset: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

export type Scenario = {
  now: Date;
  accounts: FinAccount[];
  txs: FinTx[];
  streams: FinStream[];
  liabilities: FinLiability[];
  settings: FinSettings;
};

export function collegeStudent(): Scenario {
  const accounts = [
    makeAccount({ id: IDS.checking, itemId: "item-chase", institution: "Chase", name: "Checking", mask: "2210", currentCents: 191_412, availableCents: 190_412, isSpendingCash: true }),
    makeAccount({ id: IDS.savings, itemId: "item-chase", institution: "Chase", name: "Savings", mask: "5530", subtype: "savings", currentCents: 23_643, availableCents: 23_643 }),
    makeAccount({ id: IDS.amex, itemId: "item-amex", institution: "American Express", name: "Gold", mask: "1004", type: "credit", subtype: "credit card", currentCents: 51_275, availableCents: null, limitCents: 300_000 }),
    makeAccount({ id: IDS.freedom, itemId: "item-chase", institution: "Chase", name: "Freedom", mask: "7761", type: "credit", subtype: "credit card", currentCents: 8_640, availableCents: 291_360, limitCents: 300_000 }),
    makeAccount({ id: IDS.brokerage, itemId: "item-fidelity", institution: "Fidelity", name: "Brokerage", mask: "8812", type: "investment", subtype: "brokerage", currentCents: 525_800, availableCents: null }),
  ];

  const txs: FinTx[] = [];
  const add = (id: string, overrides: Partial<FinTx>) => txs.push(makeTx({ id, ...overrides }));

  // Eight full weeks (Oct 19 – Dec 13) of the usual pattern, then this week so far.
  for (let week = 0; week < 8; week++) {
    const monday = day("2026-10-19", week * 7);
    add(`dd-tue-${week}`, { accountId: IDS.amex, date: day(monday, 1), amountCents: 2340, name: "DOORDASH*CHIPOTLE", merchantName: "DoorDash", merchantKey: "doordash", category: "FOOD_AND_DRINK" });
    add(`chipotle-${week}`, { accountId: IDS.amex, date: day(monday, 2), amountCents: 1485, name: "CHIPOTLE 1234", merchantName: "Chipotle", merchantKey: "chipotle", category: "FOOD_AND_DRINK" });
    add(`dd-fri-${week}`, { accountId: IDS.amex, date: day(monday, 4), amountCents: 1875, name: "DOORDASH*THAI", merchantName: "DoorDash", merchantKey: "doordash", category: "FOOD_AND_DRINK" });
    add(`tj-${week}`, { accountId: IDS.freedom, date: day(monday, 6), amountCents: 4630, name: "TRADER JOE S #552", merchantName: "Trader Joe's", merchantKey: "trader joes", category: "FOOD_AND_DRINK", spendingGroup: "GROCERIES" });
  }
  add("dd-tue-now", { accountId: IDS.amex, date: "2026-12-15", amountCents: 2340, name: "DOORDASH*CHIPOTLE", merchantName: "DoorDash", merchantKey: "doordash", category: "FOOD_AND_DRINK" });
  add("chipotle-now", { accountId: IDS.amex, date: "2026-12-16", amountCents: 1485, name: "CHIPOTLE 1234", merchantName: "Chipotle", merchantKey: "chipotle", category: "FOOD_AND_DRINK" });
  add("dd-pending", { accountId: IDS.amex, date: "2026-12-17", amountCents: 2340, pending: true, name: "DOORDASH*PENDING", merchantName: "DoorDash", merchantKey: "doordash", category: "FOOD_AND_DRINK", createdAt: "2026-12-17T20:00:00Z" });

  // Subscriptions and bills (in recurring streams, so not in the usual daily pace).
  add("spotify-oct", { accountId: IDS.amex, date: "2026-10-28", amountCents: 1199, name: "SPOTIFY USA", merchantName: "Spotify", merchantKey: "spotify", category: "ENTERTAINMENT" });
  add("spotify-nov", { accountId: IDS.amex, date: "2026-11-28", amountCents: 1299, name: "SPOTIFY USA", merchantName: "Spotify", merchantKey: "spotify", category: "ENTERTAINMENT" });
  add("phone-nov", { accountId: IDS.checking, date: "2026-11-02", amountCents: 4500, name: "MINT MOBILE", merchantName: "Mint Mobile", merchantKey: "mint mobile", category: "RENT_AND_UTILITIES" });
  add("phone-dec", { accountId: IDS.checking, date: "2026-12-02", amountCents: 4500, name: "MINT MOBILE", merchantName: "Mint Mobile", merchantKey: "mint mobile", category: "RENT_AND_UTILITIES" });
  add("notion-dec", { accountId: IDS.amex, date: "2026-12-05", amountCents: 1000, name: "NOTION LABS", merchantName: "Notion", merchantKey: "notion", category: "GENERAL_SERVICES" });

  // Income: parents' Zelle and an irregular payroll deposit.
  add("zelle-nov", { accountId: IDS.checking, date: "2026-11-01", amountCents: -30_000, name: "ZELLE FROM J DOE", merchantName: null, merchantKey: "zelle from j doe", category: "TRANSFER_IN" });
  add("zelle-dec", { accountId: IDS.checking, date: "2026-12-01", amountCents: -30_000, name: "ZELLE FROM J DOE", merchantName: null, merchantKey: "zelle from j doe", category: "TRANSFER_IN" });
  add("payroll-nov", { accountId: IDS.checking, date: "2026-11-13", amountCents: -41_250, name: "CAMPUS DINING PAYROLL", merchantName: null, merchantKey: "campus dining payroll", category: "INCOME" });
  add("payroll-dec", { accountId: IDS.checking, date: "2026-12-11", amountCents: -38_800, name: "CAMPUS DINING PAYROLL", merchantName: null, merchantKey: "campus dining payroll", category: "INCOME" });

  // Moves between my own accounts: a card payment and a savings transfer.
  add("freedom-pay-out", { accountId: IDS.checking, date: "2026-12-03", amountCents: 12_000, name: "CHASE CREDIT CRD AUTOPAY", merchantName: null, merchantKey: "chase credit crd autopay", category: "LOAN_PAYMENTS" });
  add("freedom-pay-in", { accountId: IDS.freedom, date: "2026-12-03", amountCents: -12_000, name: "AUTOMATIC PAYMENT - THANK", merchantName: null, merchantKey: "automatic payment thank", category: "TRANSFER_IN" });
  add("savings-out", { accountId: IDS.checking, date: "2026-11-15", amountCents: 10_000, name: "TRANSFER TO SAVINGS", merchantName: null, merchantKey: "transfer to savings", category: "TRANSFER_OUT" });
  add("savings-in", { accountId: IDS.savings, date: "2026-11-16", amountCents: -10_000, name: "TRANSFER FROM CHECKING", merchantName: null, merchantKey: "transfer from checking", category: "TRANSFER_IN" });

  // A purchase and its refund.
  add("headphones", { accountId: IDS.freedom, date: "2026-11-12", amountCents: 2599, name: "AMZN MKTP US", merchantName: "Amazon", merchantKey: "amazon", category: "GENERAL_MERCHANDISE" });
  add("headphones-refund", { accountId: IDS.freedom, date: "2026-11-20", amountCents: -2599, name: "AMZN MKTP US REFUND", merchantName: "Amazon", merchantKey: "amazon", category: "GENERAL_MERCHANDISE" });

  // This week: a flight home (large charge) and a doubled bookstore charge (possible duplicate).
  add("flight", { accountId: IDS.amex, date: "2026-12-16", amountCents: 31_000, name: "SKYWARD AIR 0062", merchantName: "Skyward Air", merchantKey: "skyward air", category: "TRAVEL", createdAt: "2026-12-16T22:00:00Z" });
  add("books-1", { accountId: IDS.freedom, date: "2026-12-16", amountCents: 4599, name: "CAMPUS BOOKSTORE", merchantName: "Campus Bookstore", merchantKey: "campus bookstore", category: "GENERAL_MERCHANDISE", createdAt: "2026-12-16T23:00:00Z" });
  add("books-2", { accountId: IDS.freedom, date: "2026-12-17", amountCents: 4599, name: "CAMPUS BOOKSTORE", merchantName: "Campus Bookstore", merchantKey: "campus bookstore", category: "GENERAL_MERCHANDISE", createdAt: "2026-12-17T21:00:00Z" });

  // A Fidelity dividend: on an investment account, so neither spending nor income for the budget.
  add("dividend", { accountId: IDS.brokerage, date: "2026-12-10", amountCents: -1240, name: "DIVIDEND RECEIVED", merchantName: null, merchantKey: "dividend received", category: "INCOME" });

  const streams = [
    makeStream({ id: IDS.spotify, accountId: IDS.amex, merchantName: "Spotify", description: "SPOTIFY USA", averageCents: 1249, lastCents: 1299, lastDate: "2026-11-28", predictedNextDate: "2026-12-28", pfcPrimary: "ENTERTAINMENT", transactionIds: ["spotify-oct", "spotify-nov"] }),
    makeStream({ id: IDS.phone, accountId: IDS.checking, merchantName: "Mint Mobile", description: "MINT MOBILE", averageCents: 4500, lastCents: 4500, lastDate: "2026-12-02", predictedNextDate: "2027-01-02", pfcPrimary: "RENT_AND_UTILITIES", transactionIds: ["phone-nov", "phone-dec"] }),
    makeStream({ id: IDS.gym, accountId: IDS.freedom, merchantName: "Iron Gym", description: "IRON GYM", averageCents: 2999, lastCents: 2999, lastDate: "2026-09-15", predictedNextDate: "2026-10-15", pfcPrimary: "PERSONAL_CARE", transactionIds: [] }),
    makeStream({ id: IDS.notion, accountId: IDS.amex, merchantName: "Notion", description: "NOTION LABS", averageCents: 1000, lastCents: 1000, lastDate: "2026-12-05", predictedNextDate: "2027-01-05", pfcPrimary: "GENERAL_SERVICES", transactionIds: ["notion-dec"] }),
    makeStream({ id: IDS.amexPayment, accountId: IDS.checking, merchantName: null, description: "AMEX EPAYMENT", averageCents: 45_000, lastCents: 45_000, lastDate: "2026-10-24", predictedNextDate: "2026-12-24", pfcPrimary: "LOAN_PAYMENTS", transactionIds: [] }),
    makeStream({ id: IDS.parents, accountId: IDS.checking, direction: "inflow", merchantName: null, description: "ZELLE FROM J DOE", averageCents: -30_000, lastCents: -30_000, lastDate: "2026-12-01", predictedNextDate: "2027-01-01", pfcPrimary: "TRANSFER_IN", transactionIds: ["zelle-nov", "zelle-dec"] }),
  ];

  const liabilities = [
    makeLiability({ accountId: IDS.amex, lastStatementBalanceCents: 48_620, lastStatementIssueDate: "2026-11-25", minimumPaymentCents: 4_000, nextPaymentDueDate: "2026-12-21", lastPaymentCents: 45_000, lastPaymentDate: "2026-10-24", isOverdue: false }),
    makeLiability({ accountId: IDS.freedom, lastStatementBalanceCents: 12_000, lastStatementIssueDate: "2026-11-28", minimumPaymentCents: 2_500, nextPaymentDueDate: "2026-12-25", lastPaymentCents: 12_000, lastPaymentDate: "2026-12-03", isOverdue: false }),
  ];

  return { now: SCENARIO_NOW, accounts, txs, streams, liabilities, settings: { ...DEFAULT_SETTINGS } };
}

const shiftKey = (key: string | null, days: number) => (key === null ? null : day(key, days));
const shiftIso = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString();

/** The same scenario moved `days` later, so E2E (which runs on the real clock) sees it as "now". */
export function shiftScenario(s: Scenario, days: number): Scenario {
  return {
    ...s,
    now: new Date(s.now.getTime() + days * 86_400_000),
    txs: s.txs.map((t) => ({ ...t, date: day(t.date, days), authorizedDate: shiftKey(t.authorizedDate, days), createdAt: shiftIso(t.createdAt, days) })),
    streams: s.streams.map((st) => ({ ...st, lastDate: shiftKey(st.lastDate, days), predictedNextDate: shiftKey(st.predictedNextDate, days) })),
    liabilities: s.liabilities.map((l) => ({
      ...l,
      lastStatementIssueDate: shiftKey(l.lastStatementIssueDate, days),
      nextPaymentDueDate: shiftKey(l.nextPaymentDueDate, days),
      lastPaymentDate: shiftKey(l.lastPaymentDate, days),
    })),
    settings: { ...s.settings, nextIncomeDate: shiftKey(s.settings.nextIncomeDate, days) },
  };
}
