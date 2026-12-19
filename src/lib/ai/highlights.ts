import type { RecapFacts } from "@/lib/finance/recap-facts";

// rankHighlights (plan: Weekly recap → Highlights): code picks what's worth saying, so the model
// never chooses its own "insight". Subscription changes always lead (money that recurs); the rest
// are ranked by how many dollars they move. Keeps the top 3.

const MAX_HIGHLIGHTS = 3;
const COMPARE_MIN_WEEKS = 2;
const SWING_MIN_CENTS = 2_500;
const SWING_MIN_PCT = 30;
const SPIKE_MIN_COUNT = 3;
const SPIKE_MULTIPLE = 2;
const LARGE_MEDIAN_MULTIPLE = 3;
const QUIET_PCT = 20;
const CLUSTER_MIN_BILLS = 3;
const CLUSTER_OVER_CENTS = 15_000;

export type Highlight =
  | { kind: "price_increase"; name: string; fromCents: number; toCents: number; date: string }
  | { kind: "new_subscription"; name: string; cents: number; date: string }
  | { kind: "category_swing"; category: string; label: string; cents: number; baselineCents: number; deltaCents: number; pct: number | null }
  | { kind: "merchant_spike"; merchant: string; cents: number; count: number; usualCount: number }
  | { kind: "large_charge"; merchant: string; label: string; cents: number; date: string; categoryMedianCents: number }
  | { kind: "quiet_week"; deltaCents: number; pct: number; baselineCents: number }
  | { kind: "income"; totalCents: number; sources: RecapFacts["income"]["sources"] }
  | { kind: "bill_cluster"; count: number; totalCents: number };

/** Tie-break order for equal dollar effects: the plan's table order. */
const KIND_ORDER: Highlight["kind"][] = ["category_swing", "merchant_spike", "large_charge", "quiet_week", "income", "bill_cluster"];

export function rankHighlights(facts: RecapFacts): Highlight[] {
  const leading: Highlight[] = [
    ...facts.subscriptions.priceChanges.map((p) => ({ kind: "price_increase" as const, ...p })),
    ...facts.subscriptions.newStreams.map((n) => ({ kind: "new_subscription" as const, ...n })),
  ];
  const ranked: { highlight: Highlight; cents: number }[] = [];
  const canCompare = facts.baselineWeeks >= COMPARE_MIN_WEEKS;

  const { largest } = facts;
  const unusual =
    largest && largest.categoryMedianCents !== null && largest.cents > LARGE_MEDIAN_MULTIPLE * largest.categoryMedianCents ? largest : null;
  if (unusual) {
    const { merchant, label, cents, date } = unusual;
    ranked.push({ highlight: { kind: "large_charge", merchant, label, cents, date, categoryMedianCents: unusual.categoryMedianCents! }, cents });
  }

  if (canCompare) {
    for (const c of facts.byCategory) {
      if (c.baselineCents === null || c.deltaCents === null) continue;
      // The unusual charge already explains its category's swing.
      if (unusual && c.category === unusual.category) continue;
      const delta = Math.abs(c.deltaCents);
      if (delta < SWING_MIN_CENTS || delta * 100 < SWING_MIN_PCT * c.baselineCents) continue;
      const { category, label, cents, baselineCents, deltaCents, pct } = c;
      ranked.push({ highlight: { kind: "category_swing", category, label, cents, baselineCents, deltaCents, pct }, cents: delta });
    }

    for (const m of facts.topMerchants) {
      if (m.usualCount === null || m.count < SPIKE_MIN_COUNT || m.count < SPIKE_MULTIPLE * m.usualCount) continue;
      ranked.push({ highlight: { kind: "merchant_spike", merchant: m.merchant, cents: m.cents, count: m.count, usualCount: m.usualCount }, cents: m.cents });
    }

    const vs = facts.vsBaseline;
    if (vs && facts.baselineCents && vs.deltaCents * 100 <= -QUIET_PCT * facts.baselineCents) {
      ranked.push({ highlight: { kind: "quiet_week", deltaCents: vs.deltaCents, pct: vs.pct, baselineCents: facts.baselineCents }, cents: -vs.deltaCents });
    }
  }

  if (facts.income.totalCents > 0) {
    ranked.push({ highlight: { kind: "income", totalCents: facts.income.totalCents, sources: facts.income.sources }, cents: facts.income.totalCents });
  }

  const { bills, billsTotalCents } = facts.comingUp;
  if (bills.length >= CLUSTER_MIN_BILLS || billsTotalCents > CLUSTER_OVER_CENTS) {
    ranked.push({ highlight: { kind: "bill_cluster", count: bills.length, totalCents: billsTotalCents }, cents: billsTotalCents });
  }

  ranked.sort((a, b) => b.cents - a.cents || KIND_ORDER.indexOf(a.highlight.kind) - KIND_ORDER.indexOf(b.highlight.kind));
  return [...leading, ...ranked.map((r) => r.highlight)].slice(0, MAX_HIGHLIGHTS);
}
