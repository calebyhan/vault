// merchant_key = normalize(merchant_name ?? name). Joins merchant rules, AI category guesses,
// counterparty aliases and the Activity search. Deliberately conservative: it strips noise
// (processor prefixes, store numbers, phone numbers, trailing state and ZIP codes, punctuation)
// but never guesses that two different words mean the same merchant. That is the similarity
// matcher's job (M3), which only ever suggests.

const PROCESSOR_PREFIX = /^(sq|sqc|tst|sp|pp|py|paypal|pos|ach|dbt|chk)\s*\*\s*/;
const US_STATES = new Set(
  (
    "al ak az ar ca co ct de dc fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa " +
    "ri sc sd tn tx ut vt va wa wv wi wy"
  ).split(" ")
);

export function merchantKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const tokens = raw
    .toLowerCase()
    .replace(PROCESSOR_PREFIX, "")
    .replace(/\bstore\s*#?\s*\d+/g, " ")
    .replace(/#\s*\d+/g, " ")
    .replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, " ")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((token) => token && !/^\d{3,}$/.test(token));

  while (tokens.length > 1 && US_STATES.has(tokens[tokens.length - 1])) tokens.pop();

  const key = tokens.join(" ");
  return key || null;
}
