import type { RecapFacts } from "@/lib/finance/recap-facts";
import { isoDayFromDateKey } from "@/lib/time-zone";
import type { Highlight } from "./highlights";

// The template recap (plan: Weekly recap → Template fallback): one sentence per highlight, filled
// from the same facts as the model's version. Deterministic, so the card is always correct even
// when the model is down. Whole dollars, except subscription prices, which keep their cents.

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

const grouping = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** "$1,284": whole dollars, no sign. */
export function dollars(cents: number): string {
  return `$${grouping.format(Math.round(Math.abs(cents) / 100))}`;
}

/** "$11.99", or "$10" for a whole-dollar price. */
export function price(cents: number): string {
  const abs = Math.abs(cents);
  return abs % 100 === 0 ? `$${grouping.format(abs / 100)}` : `$${grouping.format(Math.floor(abs / 100))}.${String(abs % 100).padStart(2, "0")}`;
}

const dayName = (date: string) => DAYS[isoDayFromDateKey(date)];
const countWord = (n: number) => (n < WORDS.length ? WORDS[n] : String(n));

function list(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function comparison(pct: number, baselineCents: number): string {
  if (pct === 0) return `right at your usual ${dollars(baselineCents)}`;
  return `${Math.abs(pct)}% ${pct > 0 ? "above" : "below"} your usual ${dollars(baselineCents)}`;
}

function headline(f: RecapFacts): string[] {
  const vs = f.vsBaseline;
  const compared = vs && f.baselineCents !== null ? comparison(vs.pct, f.baselineCents) : null;
  if (f.recurringCents === 0) {
    return [compared ? `You spent ${dollars(f.spentCents)} last week, ${compared}.` : `You spent ${dollars(f.spentCents)} last week.`];
  }
  const first = `You spent ${dollars(f.spentCents)} last week, ${dollars(f.recurringCents)} of it on bills and subscriptions.`;
  return compared ? [first, `Everyday spending was ${dollars(f.everydayCents)}, ${compared}.`] : [first];
}

function sentence(h: Highlight): string {
  switch (h.kind) {
    case "price_increase":
      return `${h.name} went from ${price(h.fromCents)} to ${price(h.toCents)}.`;
    case "new_subscription":
      return `${h.name} showed up as a new subscription: ${price(h.cents)} on ${dayName(h.date)}.`;
    case "category_swing":
      if (h.baselineCents === 0) return `${h.label} came to ${dollars(h.cents)}, where a usual week has none.`;
      if (h.deltaCents > 0) return `${h.label} came to ${dollars(h.cents)} against a typical ${dollars(h.baselineCents)}.`;
      return `${h.label} came to ${dollars(h.cents)}, ${Math.abs(h.pct ?? 0)}% under its usual ${dollars(h.baselineCents)}.`;
    case "merchant_spike":
      return `${h.merchant} charged ${h.count} times for ${dollars(h.cents)}, against a usual ${h.usualCount} a week.`;
    case "large_charge":
      return `${h.merchant}'s ${dollars(h.cents)} charge on ${dayName(h.date)} stood out: a typical ${h.label.toLowerCase()} charge is ${dollars(h.categoryMedianCents)}.`;
    case "quiet_week":
      return `That's ${dollars(h.deltaCents)} less than a usual week.`;
    case "income": {
      const [only] = h.sources;
      if (h.sources.length === 1) return `${dollars(only.cents)} came in from ${only.source} on ${dayName(only.date)}.`;
      return `${dollars(h.totalCents)} came in: ${list(h.sources.map((s) => `${dollars(s.cents)} from ${s.source}`))}.`;
    }
    case "bill_cluster":
      return h.count === 1
        ? `One bill (${dollars(h.totalCents)}) is due this week.`
        : `${countWord(h.count)} bills (${dollars(h.totalCents)}) are due this week.`;
  }
}

function cardDues(f: RecapFacts): string[] {
  const dues = f.comingUp.cardDues;
  if (dues.length === 0) return [];
  if (dues.length === 1) return [`Your ${dues[0].card} payment is due ${dayName(dues[0].date)}.`];
  return [`Card payments are due for ${list(dues.map((d) => `${d.card} on ${dayName(d.date)}`))}.`];
}

export function recapTemplate(facts: RecapFacts, highlights: Highlight[]): string {
  return [...headline(facts), ...highlights.map(sentence), ...cardDues(facts), ...facts.notes].join(" ");
}

/** "Last week: $412 spent, 18% above usual" (plan: Weekly recap → Delivery). */
export function recapPushTitle(facts: RecapFacts): string {
  const base = `Last week: ${dollars(facts.spentCents)} spent`;
  const vs = facts.vsBaseline;
  if (!vs) return base;
  if (vs.pct === 0) return `${base}, right at usual`;
  return `${base}, ${Math.abs(vs.pct)}% ${vs.pct > 0 ? "above" : "below"} usual`;
}

/** Up to the first sentence end that isn't a decimal point ("$11.99" stays whole). */
export function firstSentence(text: string): string {
  const match = /^.*?[.!?](?=\s|$)/.exec(text);
  return match ? match[0] : text;
}
