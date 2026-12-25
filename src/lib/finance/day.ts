import type { FinTx } from "./types";

/**
 * The day a transaction belongs to: when I made it, not when the bank posted it. The same rule as
 * v_transactions.spent_on, so a total and the list it links to always agree.
 */
export const spentOn = (t: FinTx): string => t.authorizedDate ?? t.date;
