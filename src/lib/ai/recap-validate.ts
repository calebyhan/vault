import type { RecapFacts } from "@/lib/finance/recap-facts";

// The model's text is accepted only if it passes these checks (plan: Weekly recap → Validator).
// Every $ amount and % must come from the facts, so a made-up number can never reach the card.

const MIN_CHARS = 200;
const MAX_CHARS = 900;
const DOLLAR_TOLERANCE_CENTS = 100;
const PCT_TOLERANCE = 1;

/** Advice and judgment the prompt rules out. Matched as whole words, case ignored. */
export const BANNED_PHRASES = [
  "you should",
  "consider",
  "try to",
  "make sure",
  "be sure to",
  "recommend",
  "might want to",
  "splurge",
  "great job",
  "good job",
  "well done",
  "nice work",
  "impressive",
  "overspent",
  "overspending",
  "treat yourself",
  "be careful",
];

const MARKDOWN = /(^|\n)\s*([-*•#>]|\d+[.)])\s|\*\*|__|`|(^|\n)#/;
const DOLLARS = /\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/g;
const PERCENTS = /(\d+(?:\.\d+)?)\s?(?:%|percent\b)/gi;

export type Validation = { ok: true } | { ok: false; reason: string };

/** Every amount (a "cents" or "...Cents" key, as a magnitude) and every "pct". */
function factNumbers(facts: RecapFacts): { cents: number[]; pcts: number[] } {
  const cents: number[] = [];
  const pcts: number[] = [];
  const walk = (value: unknown, key: string) => {
    if (typeof value === "number") {
      if (key === "cents" || key.endsWith("Cents")) cents.push(Math.abs(value));
      else if (key === "pct") pcts.push(Math.abs(value));
    } else if (Array.isArray(value)) {
      for (const v of value) walk(v, key);
    } else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) walk(v, k);
    }
  };
  walk(facts, "");
  return { cents, pcts };
}

export function validateRecap(text: string, facts: RecapFacts): Validation {
  const length = text.trim().length;
  if (length < MIN_CHARS || length > MAX_CHARS) return { ok: false, reason: `it's ${length} characters; it must be ${MIN_CHARS} to ${MAX_CHARS}` };
  if (MARKDOWN.test(text)) return { ok: false, reason: "it uses markdown or a list" };

  const lower = text.toLowerCase();
  const banned = BANNED_PHRASES.find((phrase) => new RegExp(`\\b${phrase}\\b`).test(lower));
  if (banned) return { ok: false, reason: `it uses "${banned}"` };

  const problem = numberProblem(text, facts);
  return problem ? { ok: false, reason: problem } : { ok: true };
}

/** The first $ amount or % in the text that isn't in the facts, or null. The template is held to this too. */
export function numberProblem(text: string, facts: RecapFacts): string | null {
  const { cents, pcts } = factNumbers(facts);
  for (const match of text.matchAll(DOLLARS)) {
    const amount = Number(match[1].replaceAll(",", "")) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
    if (!cents.some((c) => Math.abs(c - amount) <= DOLLAR_TOLERANCE_CENTS)) return `${match[0].replace(/\s/g, "")} isn't in the facts`;
  }
  for (const match of text.matchAll(PERCENTS)) {
    const value = Number(match[1]);
    if (!pcts.some((p) => Math.abs(p - value) <= PCT_TOLERANCE)) return `${match[1]}% isn't in the facts`;
  }
  return null;
}
