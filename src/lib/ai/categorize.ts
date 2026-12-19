import { PFC_PRIMARIES } from "@/lib/activity/categories";
import { personToPersonService } from "@/lib/finance/recap-facts";
import type { ChatMessage } from "./llm";

// AI categorization for merchants Plaid is unsure about (plan: Categories). v1's prompt builder,
// carried over to PFC primaries: one call covers up to 50 merchants, each asked about once ever.
// Only merchant names and the bank's guess leave the app.

export const BATCH_SIZE = 50;

/** What the model may answer: PFC primaries, minus the ones that decide spending vs income. */
export const AI_CATEGORIES = PFC_PRIMARIES.filter((c) => !["INCOME", "TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS"].includes(c));

export type PendingMerchant = { merchantKey: string; bankCategory: string | null; transactions: number };

/** Up to 50 merchants, each once. Person-to-person payments never go: their payees are people. */
export function buildCategorizationBatch(pending: PendingMerchant[]): PendingMerchant[] {
  const seen = new Set<string>();
  return pending
    .filter((p) => {
      if (seen.has(p.merchantKey) || personToPersonService(p.merchantKey)) return false;
      seen.add(p.merchantKey);
      return true;
    })
    .slice(0, BATCH_SIZE);
}

const SYSTEM = `You assign each merchant from a person's bank and card statements to one Plaid personal finance category. Names are normalized: lower case, store numbers removed.

Categories:
- FOOD_AND_DRINK: restaurants, cafes, coffee shops, bars, fast food, food delivery, groceries and supermarkets
- GENERAL_MERCHANDISE: retail stores and online shopping, department stores, bookstores, electronics
- TRANSPORTATION: gas stations and fuel, rideshare, public transit, tolls, parking
- TRAVEL: airlines, hotels, car rentals, short-term rentals, travel booking
- ENTERTAINMENT: streaming, movies, concerts, sports events, games, music
- MEDICAL: pharmacies, doctors, dentists, medical services
- PERSONAL_CARE: gyms, salons, barbers, spas, beauty products
- HOME_IMPROVEMENT: home improvement stores, furniture, garden supplies
- RENT_AND_UTILITIES: rent, phone, internet, electric, water
- GENERAL_SERVICES: software and subscriptions to services, insurance, education, shipping, other services
- GOVERNMENT_AND_NON_PROFIT: taxes, government fees, donations
- BANK_FEES: bank and card fees, interest charges

Rules:
1. A fuel station is TRANSPORTATION even when a grocer runs it ("kroger fuel"); the grocer itself is FOOD_AND_DRINK.
2. Food delivery (DoorDash, Uber Eats, Grubhub) is FOOD_AND_DRINK.
3. Amazon is GENERAL_MERCHANDISE.
4. The bank's guess is a hint: keep it unless the name clearly says otherwise.

Answer with one JSON object mapping every merchant, exactly as given, to its category.`;

export function categorizationMessages(batch: PendingMerchant[]): ChatMessage[] {
  const merchants = batch.map((p) => ({ merchant: p.merchantKey, bankGuess: p.bankCategory }));
  return [
    { role: "system", content: SYSTEM },
    { role: "user", content: `Merchants: ${JSON.stringify(merchants)}` },
  ];
}

/** OpenAI-style structured output: every merchant required, each one of the allowed categories. */
export function categorizationSchema(batch: PendingMerchant[]) {
  return {
    type: "json_schema",
    json_schema: {
      name: "merchant_categories",
      strict: true,
      schema: {
        type: "object",
        properties: Object.fromEntries(batch.map((p) => [p.merchantKey, { type: "string", enum: AI_CATEGORIES }])),
        required: batch.map((p) => p.merchantKey),
        additionalProperties: false,
      },
    },
  };
}

export class CategorizationParseError extends Error {
  constructor() {
    super("categorization answer is not a JSON object");
    this.name = "CategorizationParseError";
  }
}

/** The allowed answers for merchants in the batch. A provider without strict mode may wrap or skip some. */
export function parseCategorization(text: string, batch: PendingMerchant[]): Map<string, string> {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  let parsed: unknown = null;
  try {
    parsed = start >= 0 && end > start ? JSON.parse(text.slice(start, end + 1)) : null;
  } catch {
    parsed = null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new CategorizationParseError();

  const answers = parsed as Record<string, unknown>;
  const allowed = new Set(AI_CATEGORIES);
  const result = new Map<string, string>();
  for (const { merchantKey } of batch) {
    const category = answers[merchantKey];
    if (typeof category === "string" && allowed.has(category)) result.set(merchantKey, category);
  }
  return result;
}
