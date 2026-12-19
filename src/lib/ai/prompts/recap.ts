import type { RecapFacts } from "@/lib/finance/recap-facts";
import type { Highlight } from "../highlights";
import type { ChatMessage } from "../llm";

// The recap prompt (plan: Weekly recap → Prompt). Bump PROMPT_VERSION on any change to the text,
// so every stored recap says which prompt wrote it.

export const PROMPT_VERSION = 1;

const SYSTEM = [
  "You write a 4–6 sentence weekly money note for one person's private finance app.",
  "Plain prose in one paragraph, 200 to 900 characters. No lists, headers, emoji or markdown.",
  "Matter-of-fact, like a friend reading the statement with them: no advice (\"you should\", \"consider\", \"try to\"), no judgment (\"splurge\", \"great job\").",
  "Use only numbers that appear in the facts. Amounts are US dollars: round them to whole dollars, except subscription prices, which keep their cents. Percentages are whole numbers.",
  "Don't add up or subtract amounts yourself; if a number isn't in the facts, leave it out.",
  "\"everyday\" spending leaves out bills and subscriptions; \"usual\" means the weekly average over the baseline weeks.",
  "Don't restate the safe-to-spend number; it's already on screen.",
].join(" ");

const toDollars = (cents: number) => Math.round(cents) / 100;

/** The facts as the model sees them: every cents amount in dollars, "fooCents" renamed "fooUsd". */
export function factsForModel(value: unknown, key = ""): unknown {
  if (typeof value === "number" && (key === "cents" || key.endsWith("Cents"))) return toDollars(value);
  if (Array.isArray(value)) return value.map((v) => factsForModel(v, key));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k === "cents" ? "usd" : k.endsWith("Cents") ? `${k.slice(0, -5)}Usd` : k, factsForModel(v, k)])
    );
  }
  return value;
}

export function buildRecapMessages(facts: RecapFacts, highlights: Highlight[], retryReason?: string): ChatMessage[] {
  const lines = [
    `The week is ${facts.weekStart} (Monday) to ${facts.weekEnd} (Sunday).`,
    "Open with last week's spending against usual. Then cover the highlights, most notable first: lead with #1, and cover #2 and #3 if they fit.",
    ...highlights.map((h, i) => `#${i + 1} ${JSON.stringify(factsForModel(h))}`),
    ...(highlights.length === 0 ? ["(No highlights: an ordinary week. Say so briefly.)"] : []),
    `Facts: ${JSON.stringify(factsForModel(facts))}`,
    "If notes is non-empty, mention it once, last.",
  ];
  if (retryReason) lines.push(`Your previous draft was rejected: ${retryReason}. Write it again, following every rule.`);
  return [
    { role: "system", content: SYSTEM },
    { role: "user", content: lines.join("\n") },
  ];
}
