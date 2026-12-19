import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildCategorizationBatch,
  CategorizationParseError,
  categorizationMessages,
  categorizationSchema,
  parseCategorization,
  type PendingMerchant,
} from "@/lib/ai/categorize";
import { LlmError, type ChatMessage, type ChatResult } from "@/lib/ai/llm";
import { callsInLastDay } from "./ai-usage";

// The categorization step of the notifications tick (plan: Categories → Drip-fed after the
// backfill): one batch of up to 50 unsure merchants per tick, inside a daily budget that leaves
// most of Groq's 100 requests a day free. A failed batch stores nothing and is retried next tick.

/** Of Groq's 100 requests a day per model; the recap and its retries need only a few. */
export const DAILY_CATEGORIZE_CALLS = 40;
/** Read a few more than a batch: person-to-person keys are filtered out in code too. */
const QUEUE_READ = 80;

export type CategorizeLlm = (messages: ChatMessage[], responseFormat: unknown) => Promise<ChatResult>;
export type CategorizeDeps = { db: SupabaseClient; now: () => Date; llm: CategorizeLlm | null };
export type CategorizeResult = { asked: number; stored: number; failure: string | null };

export async function runCategorization({ db, now: clock, llm }: CategorizeDeps): Promise<CategorizeResult> {
  if (!llm) return { asked: 0, stored: 0, failure: "no model configured" };
  if ((await callsInLastDay(db, "categorize", clock())) >= DAILY_CATEGORIZE_CALLS) return { asked: 0, stored: 0, failure: "daily budget used" };

  const { data, error } = await db.rpc("pending_ai_merchants", { p_limit: QUEUE_READ });
  if (error) throw new Error(`categorize: reading the queue failed: ${error.message}`);
  const batch = buildCategorizationBatch(
    ((data ?? []) as { merchant_key: string; bank_category: string | null; transactions: number }[]).map(
      (r): PendingMerchant => ({ merchantKey: r.merchant_key, bankCategory: r.bank_category, transactions: Number(r.transactions) })
    )
  );
  if (batch.length === 0) return { asked: 0, stored: 0, failure: null };

  let answer: ChatResult;
  let categories: Map<string, string>;
  try {
    answer = await llm(categorizationMessages(batch), categorizationSchema(batch));
    categories = parseCategorization(answer.text, batch);
  } catch (err) {
    if (err instanceof LlmError || err instanceof CategorizationParseError) {
      return { asked: batch.length, stored: 0, failure: err.message };
    }
    throw err;
  }

  if (categories.size > 0) {
    const { error: writeError } = await db.from("merchant_ai_categories").upsert(
      [...categories].map(([merchant_key, category]) => ({ merchant_key, category, model: answer.model })),
      { onConflict: "merchant_key", ignoreDuplicates: true }
    );
    if (writeError) throw new Error(`categorize: storing guesses failed: ${writeError.message}`);
  }
  return { asked: batch.length, stored: categories.size, failure: null };
}
