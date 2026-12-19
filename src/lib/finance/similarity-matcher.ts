// Merchant similarity, ported from v1 (src/lib/vendor-matching/similarity-matcher.ts at aa7acee),
// the one v1 file the plan carries over. v1 first extracted a "vendor core" from raw bank text;
// v2 already has merchant_key (merchant-key.ts), so this works on keys directly and lower-case.
// Used by Activity's "Also N similar merchants" when a category becomes a merchant rule.

const ABBREVIATIONS: Record<string, string> = {
  mkt: "market",
  mktpl: "marketplace",
  mktp: "marketplace",
  st: "street",
  ave: "avenue",
  blvd: "boulevard",
  corp: "corporation",
  inc: "incorporated",
  intl: "international",
  natl: "national",
  svc: "service",
  svcs: "services",
  co: "company",
  dept: "department",
  deli: "delicatessen",
  rest: "restaurant",
  cafe: "coffee",
};

export function expandAbbreviations(text: string): string {
  return text
    .split(" ")
    .map((word) => ABBREVIATIONS[word] ?? word)
    .join(" ");
}

/** Jaro-Winkler similarity, 0 (different) to 1 (identical); weighs a shared prefix (up to 4). */
export function jaroWinkler(s1: string, s2: string): number {
  if (s1 === s2) return 1;
  const len1 = s1.length;
  const len2 = s2.length;
  if (len1 === 0 || len2 === 0) return 0;

  const window = Math.max(0, Math.floor(Math.max(len1, len2) / 2) - 1);
  const m1 = new Array<boolean>(len1).fill(false);
  const m2 = new Array<boolean>(len2).fill(false);
  let matches = 0;
  for (let i = 0; i < len1; i++) {
    for (let j = Math.max(0, i - window); j < Math.min(i + window + 1, len2); j++) {
      if (m2[j] || s1[i] !== s2[j]) continue;
      m1[i] = m2[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;

  let transpositions = 0;
  for (let i = 0, k = 0; i < len1; i++) {
    if (!m1[i]) continue;
    while (!m2[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }
  const jaro = (matches / len1 + matches / len2 + (matches - transpositions / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < Math.min(4, len1, len2) && s1[prefix] === s2[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

/** Jaccard overlap of words, for multi-word merchants whose word order differs. */
export function tokenSimilarity(s1: string, s2: string): number {
  const a = new Set(s1.split(" ").filter(Boolean));
  const b = new Set(s2.split(" ").filter(Boolean));
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  const shared = [...a].filter((t) => b.has(t)).length;
  return shared / new Set([...a, ...b]).size;
}

type Scored = { score: number; method: "exact" | "token" | "jaro-winkler" };

function score(k1: string, k2: string): Scored {
  if (k1 === k2) return { score: 1, method: "exact" };
  const e1 = expandAbbreviations(k1);
  const e2 = expandAbbreviations(k2);
  if (e1 === e2) return { score: 0.95, method: "exact" };
  if (e1.includes(" ") || e2.includes(" ")) {
    const t = tokenSimilarity(e1, e2);
    if (t >= 0.5) return { score: t, method: "token" };
  }
  return { score: jaroWinkler(e1, e2), method: "jaro-winkler" };
}

export function merchantSimilarity(k1: string, k2: string): number {
  return score(k1, k2).score;
}

/** Merchant keys close enough to suggest for the same rule: half the words shared, or spelled nearly alike. */
export function similarMerchants(target: string, keys: string[], opts: { limit?: number } = {}): string[] {
  return [...new Set(keys)]
    .filter((k) => k !== target)
    .map((k) => ({ k, ...score(target, k) }))
    .filter((s) => (s.method === "token" ? s.score >= 0.5 : s.score >= 0.85))
    .sort((a, b) => b.score - a.score || a.k.localeCompare(b.k))
    .slice(0, opts.limit ?? 5)
    .map((s) => s.k);
}
