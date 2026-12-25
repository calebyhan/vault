// Plaid's personal finance categories (PFC primaries) are vault's only category list (plan:
// Categories). Overrides and rules pick from it; the UI shows plain names.

const LABELS: Record<string, string> = {
  INCOME: "Income",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
  LOAN_PAYMENTS: "Loan and card payments",
  BANK_FEES: "Bank fees",
  ENTERTAINMENT: "Entertainment",
  FOOD_AND_DRINK: "Food and drink",
  GENERAL_MERCHANDISE: "Shopping",
  HOME_IMPROVEMENT: "Home improvement",
  MEDICAL: "Medical",
  PERSONAL_CARE: "Personal care",
  GENERAL_SERVICES: "Services",
  GOVERNMENT_AND_NON_PROFIT: "Government and nonprofit",
  TRANSPORTATION: "Transportation",
  TRAVEL: "Travel",
  RENT_AND_UTILITIES: "Rent and utilities",
};

export const PFC_PRIMARIES = Object.keys(LABELS);
export const TRANSFER_CATEGORIES = new Set(["TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS"]);

/**
 * v_transactions.spending_group: the PFC primaries with food split in two, plus one for no category.
 * Spending totals by these and Activity can filter by them; edits and rules still pick a primary.
 */
const FOOD_GROUPS: Record<string, string> = { GROCERIES: "Groceries", RESTAURANTS: "Restaurants and other food" };

/** What Activity's category filter offers: every primary, food's two groups under it, and none. */
export const FILTER_CATEGORIES = [...PFC_PRIMARIES.flatMap((c) => (c === "FOOD_AND_DRINK" ? [c, ...Object.keys(FOOD_GROUPS)] : [c])), "UNCATEGORIZED"];

/** The spending groups a category filter covers. */
export function spendingGroupsOf(categories: string[]): string[] {
  return [...new Set(categories.flatMap((c) => (c === "FOOD_AND_DRINK" ? Object.keys(FOOD_GROUPS) : [c])))];
}

export function categoryLabel(code: string | null): string {
  if (!code) return "Uncategorized";
  const known = LABELS[code] ?? FOOD_GROUPS[code];
  if (known) return known;
  const words = code.toLowerCase().replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const SOURCES: Record<string, string> = { bank: "From bank data", ai: "Guessed by AI", rule: "Your rule", override: "Changed by you" };

/** Under the category in the transaction sheet: where it came from. */
export function sourceLabel(source: string): string {
  return SOURCES[source] ?? "From bank data";
}
