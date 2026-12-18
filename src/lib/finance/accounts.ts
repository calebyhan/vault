import { toCents } from "./money";

type BalanceRow = { type: string | null; current_balance: number | string | null; available_balance: number | string | null };

/**
 * The amount an account shows on the Accounts tab, in cents.
 * Checking and savings: available balance (what can be spent), else current.
 * Cards and loans: what's owed, as a negative number (Plaid reports it as a positive current balance).
 * Investments and anything else: current value.
 */
export function displayBalanceCents(account: BalanceRow): number | null {
  const current = toCents(account.current_balance);
  switch (account.type) {
    case "depository":
      return toCents(account.available_balance) ?? current;
    case "credit":
    case "loan":
      return current === null ? null : current === 0 ? 0 : -current;
    default:
      return current;
  }
}
