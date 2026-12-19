import type { SupabaseClient } from "@supabase/supabase-js";
import { configuredCategorizeLlm, configuredRecapLlm } from "@/lib/ai/configured";
import type { ChatResult } from "@/lib/ai/llm";

// Every model call is logged to ai_usage_events (plan: Free-tier budget): tokens on success, the
// reason on failure. Logging never breaks the call it wraps.

export type UsageKind = "recap" | "categorize";

async function log(db: SupabaseClient, row: Record<string, unknown>) {
  const { error } = await db.from("ai_usage_events").insert(row);
  if (error) console.error("[ai] usage log failed", { message: error.message });
}

export function withUsage<A extends unknown[]>(db: SupabaseClient, kind: UsageKind, call: (...args: A) => Promise<ChatResult>) {
  return async (...args: A): Promise<ChatResult> => {
    try {
      const result = await call(...args);
      await log(db, { kind, model: result.model, prompt_tokens: result.promptTokens, completion_tokens: result.completionTokens, ok: true });
      return result;
    } catch (error) {
      await log(db, { kind, ok: false, error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  };
}

/** Calls of one kind in the 24 hours before `now`, failed ones included (they spend requests too). */
export async function callsInLastDay(db: SupabaseClient, kind: UsageKind, now: Date): Promise<number> {
  const { count, error } = await db
    .from("ai_usage_events")
    .select("id", { count: "exact", head: true })
    .eq("kind", kind)
    .gte("created_at", new Date(now.getTime() - 86_400_000).toISOString());
  if (error) throw new Error(`ai usage: counting calls failed: ${error.message}`);
  return count ?? 0;
}

/** The configured models with every call logged, or null when no provider is configured. */
export function loggedRecapLlm(db: SupabaseClient) {
  const llm = configuredRecapLlm();
  return llm ? withUsage(db, "recap", llm) : null;
}

export function loggedCategorizeLlm(db: SupabaseClient) {
  const llm = configuredCategorizeLlm();
  return llm ? withUsage(db, "categorize", llm) : null;
}
