const SHORT: Record<string, string> = { "American Express": "Amex", "Bank of America": "BofA" };

/** Short names for long institution names, so ledger rows fit a phone ("Amex Gold 1004"). */
export function shortInstitution(name: string): string {
  return SHORT[name] ?? name;
}
