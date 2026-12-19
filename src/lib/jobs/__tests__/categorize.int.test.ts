import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LlmError, type ChatMessage, type ChatResult } from "@/lib/ai/llm";
import { createTestUser, deleteTestUser, localAdmin } from "@/test/db";
import { withUsage } from "../ai-usage";
import { DAILY_CATEGORIZE_CALLS, runCategorization } from "../categorize";

// Layer 3: AI categorization against local Supabase with the model faked. merchant_ai_categories
// and ai_usage_events are shared tables, so this test tags its rows and removes them afterwards.

let db: SupabaseClient;
let userId: string;
const tag = `int${randomBytes(3).toString("hex")}`;
const NOW = new Date("2026-12-19T15:00:00Z");
const MODEL = `test-model-${tag}`;
const keys = { bodega: `${tag} corner bodega`, fuel: `${tag} kroger fuel`, sure: `${tag} big grocer`, zelle: `${tag} zelle to j doe` };

type Call = { messages: ChatMessage[]; format: unknown };

function fakeLlm(answer: (requested: string[]) => Record<string, string>) {
  const calls: Call[] = [];
  const llm = vi.fn(async (messages: ChatMessage[], format: unknown): Promise<ChatResult> => {
    calls.push({ messages, format });
    const requested = (format as { json_schema: { schema: { required: string[] } } }).json_schema.schema.required;
    return { text: JSON.stringify(answer(requested)), model: MODEL, promptTokens: 100, completionTokens: 50 };
  });
  return { llm, calls };
}

const answerAll = (requested: string[]) =>
  Object.fromEntries(requested.map((k) => [k, k === keys.fuel ? "TRANSPORTATION" : "FOOD_AND_DRINK"]));

async function cleanup() {
  await db.from("merchant_ai_categories").delete().like("merchant_key", `${tag}%`);
  await db.from("ai_usage_events").delete().or(`model.eq.${MODEL},error.like.${MODEL}*`);
}

async function categories(key: string) {
  const { data, error } = await db.from("v_transactions").select("effective_category, category_source").eq("user_id", userId).eq("merchant_key", key);
  if (error) throw error;
  return data;
}

beforeEach(async () => {
  db = localAdmin();
  await cleanup();
  if (userId) await deleteTestUser(db, userId);
  userId = await createTestUser(db);
  const item = (
    await db
      .from("plaid_items")
      .insert({ user_id: userId, plaid_item_id: `${tag}-item`, institution_id: "ins_t", institution_name: "Bank", access_token_enc: "\\x00", products: ["transactions"] })
      .select("id")
      .single()
  ).data!;
  const account = (
    await db.from("accounts").insert({ user_id: userId, item_id: item.id, plaid_account_id: `${tag}-acct`, name: "Card", type: "credit" }).select("id").single()
  ).data!;
  const rows = [
    ...[1, 2, 3, 4, 5].map((n) => [keys.bodega, "GENERAL_MERCHANDISE", "LOW", n] as const),
    ...[6, 7, 8, 9].map((n) => [keys.fuel, "FOOD_AND_DRINK", "UNKNOWN", n] as const),
    [keys.sure, "FOOD_AND_DRINK", "VERY_HIGH", 10] as const,
    ...[11, 12, 13, 14, 15, 16].map((n) => [keys.zelle, "GENERAL_SERVICES", "LOW", n] as const),
  ];
  const { error } = await db.from("transactions").insert(
    rows.map(([key, pfc, confidence, n]) => ({
      user_id: userId,
      account_id: account.id,
      plaid_transaction_id: `${tag}-tx-${n}`,
      pending: false,
      date: "2026-12-10",
      amount: 12.5,
      name: key.toUpperCase(),
      merchant_key: key,
      pfc_primary: pfc,
      pfc_confidence: confidence,
    }))
  );
  if (error) throw error;
});

afterAll(async () => {
  await cleanup();
  if (userId) await deleteTestUser(db, userId);
});

describe("runCategorization", () => {
  it("asks once for unsure merchants, stores the answers, and the ledger shows them as AI guesses", async () => {
    const { llm, calls } = fakeLlm(answerAll);
    const result = await runCategorization({ db, now: () => NOW, llm });

    const asked = (calls[0].format as { json_schema: { schema: { required: string[] } } }).json_schema.schema.required;
    expect(asked).toEqual(expect.arrayContaining([keys.bodega, keys.fuel]));
    expect(asked).not.toContain(keys.sure);
    expect(asked).not.toContain(keys.zelle);
    expect(calls[0].messages[1].content).not.toMatch(/12\.5|Card|acct/);
    expect(result).toMatchObject({ failure: null });
    expect(result.stored).toBeGreaterThanOrEqual(2);

    expect(await categories(keys.bodega)).toEqual(Array(5).fill({ effective_category: "FOOD_AND_DRINK", category_source: "ai" }));
    expect(await categories(keys.fuel)).toEqual(Array(4).fill({ effective_category: "TRANSPORTATION", category_source: "ai" }));
    expect(await categories(keys.sure)).toEqual([{ effective_category: "FOOD_AND_DRINK", category_source: "bank" }]);
  });

  it("never asks about a merchant twice", async () => {
    const first = fakeLlm(answerAll);
    await runCategorization({ db, now: () => NOW, llm: first.llm });
    const second = fakeLlm(answerAll);
    await runCategorization({ db, now: () => NOW, llm: second.llm });
    const asked = second.calls.flatMap((c) => (c.format as { json_schema: { schema: { required: string[] } } }).json_schema.schema.required);
    expect(asked).not.toContain(keys.bodega);
    expect(asked).not.toContain(keys.fuel);
  });

  it("does nothing without a model", async () => {
    expect(await runCategorization({ db, now: () => NOW, llm: null })).toEqual({ asked: 0, stored: 0, failure: "no model configured" });
    expect(await categories(keys.bodega)).toEqual(Array(5).fill({ effective_category: "GENERAL_MERCHANDISE", category_source: "bank" }));
  });

  it("stops for the day once the daily budget of calls is used", async () => {
    const used = Array.from({ length: DAILY_CATEGORIZE_CALLS }, () => ({ kind: "categorize", model: MODEL, ok: true, created_at: "2026-12-19T03:00:00Z" }));
    const { error } = await db.from("ai_usage_events").insert(used);
    if (error) throw error;
    const { llm } = fakeLlm(answerAll);
    expect(await runCategorization({ db, now: () => NOW, llm })).toEqual({ asked: 0, stored: 0, failure: "daily budget used" });
    expect(llm).not.toHaveBeenCalled();
  });

  it("stores nothing when the provider fails or answers nonsense, so the merchants wait for the next tick", async () => {
    const failing = vi.fn(async () => {
      throw new LlmError("rate_limited", "openai/gpt-oss-20b is rate limited", 429);
    });
    expect(await runCategorization({ db, now: () => NOW, llm: failing })).toMatchObject({ stored: 0, failure: "openai/gpt-oss-20b is rate limited" });

    const nonsense = vi.fn(async (): Promise<ChatResult> => ({ text: "food, probably", model: MODEL, promptTokens: 1, completionTokens: 1 }));
    expect(await runCategorization({ db, now: () => NOW, llm: nonsense })).toMatchObject({ stored: 0, failure: "categorization answer is not a JSON object" });
    expect(await categories(keys.bodega)).toEqual(Array(5).fill({ effective_category: "GENERAL_MERCHANDISE", category_source: "bank" }));
  });

  it("doesn't swallow programming errors", async () => {
    const broken = vi.fn(async () => {
      throw new TypeError("boom");
    });
    await expect(runCategorization({ db, now: () => NOW, llm: broken })).rejects.toThrow("boom");
  });
});

describe("withUsage", () => {
  it("logs each call's tokens, and failures with their reason, then passes the result on", async () => {
    const ok = withUsage(db, "categorize", async () => ({ text: "x", model: MODEL, promptTokens: 120, completionTokens: 30 }));
    expect((await ok()).text).toBe("x");
    const bad = withUsage(db, "recap", async (): Promise<ChatResult> => {
      throw new LlmError("http", `${MODEL} answered 500`, 500);
    });
    await expect(bad()).rejects.toThrow("answered 500");

    const { data } = await db
      .from("ai_usage_events")
      .select("kind, model, prompt_tokens, completion_tokens, ok, error")
      .or(`model.eq.${MODEL},error.like.${MODEL}*`)
      .order("id");
    expect(data).toEqual([
      { kind: "categorize", model: MODEL, prompt_tokens: 120, completion_tokens: 30, ok: true, error: null },
      { kind: "recap", model: null, prompt_tokens: null, completion_tokens: null, ok: false, error: `${MODEL} answered 500` },
    ]);
  });
});
