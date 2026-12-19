import { describe, expect, it, vi } from "vitest";
import { rankHighlights } from "@/lib/ai/highlights";
import { LlmError, type ChatMessage } from "@/lib/ai/llm";
import { buildRecapMessages, factsForModel, PROMPT_VERSION } from "@/lib/ai/prompts/recap";
import { generateRecap } from "@/lib/ai/recap";
import { recapTemplate } from "@/lib/ai/recap-template";
import { recapFacts } from "@/lib/finance/recap-facts";
import { collegeStudent } from "@/test/scenario";

const s = collegeStudent();
const facts = recapFacts(
  { accounts: s.accounts, txs: s.txs, streams: s.streams, liabilities: s.liabilities, snapshots: [], aliases: new Map(), historyStart: null, notes: [] },
  "2026-12-14"
);
const TEMPLATE = recapTemplate(facts, rankHighlights(facts));

const GOOD =
  "Last week came to $464, about 349% above your usual $103 for everyday spending. " +
  "Most of it was travel: a $310 charge at Skyward Air, in a category that's usually empty. " +
  "Shopping added $92, all at Campus Bookstore across two charges, while food and drink came in lighter " +
  "at $62, 40% under its usual $103. Your Amex payment is due Monday.";
const MADE_UP = GOOD.replace("$92", "$275");

const result = (text: string) => ({ text, model: "openai/gpt-oss-120b", promptTokens: 1, completionTokens: 1 });

describe("factsForModel", () => {
  it("hands the model dollars, not cents, under matching key names", () => {
    const view = factsForModel(facts) as Record<string, unknown>;
    expect(view.spentUsd).toBe(463.63);
    expect(view.baselineUsd).toBe(103.3);
    expect(view).not.toHaveProperty("spentCents");
    expect((view.largest as Record<string, unknown>).usd).toBe(310);
    expect(JSON.stringify(view)).not.toMatch(/Cents|"cents"/);
  });
});

describe("buildRecapMessages", () => {
  it("sets the rules in the system message and orders the highlights in the user message", () => {
    const [system, user] = buildRecapMessages(facts, rankHighlights(facts));
    expect(system.role).toBe("system");
    expect(system.content).toMatch(/4–6 sentence/);
    expect(system.content).toMatch(/no advice/i);
    expect(system.content).toMatch(/only numbers that appear in the facts/i);
    expect(system.content).toMatch(/safe-to-spend/);
    expect(user.role).toBe("user");
    const one = user.content.indexOf("\n#1 {");
    const two = user.content.indexOf("\n#2 {");
    expect(one).toBeGreaterThan(-1);
    expect(two).toBeGreaterThan(one);
    expect(user.content).toContain('"label":"Travel"');
    expect(user.content).toMatch(/If notes is non-empty, mention it once, last/);
    expect(user.content).not.toMatch(/Cents/);
  });

  it("adds the reason when retrying", () => {
    const [, user] = buildRecapMessages(facts, rankHighlights(facts), "$275 isn't in the facts");
    expect(user.content).toMatch(/previous draft was rejected: \$275 isn't in the facts/);
  });

  it("is versioned", () => {
    expect(PROMPT_VERSION).toBe(1);
  });
});

describe("generateRecap", () => {
  it("uses the template when no model is configured", async () => {
    expect(await generateRecap(facts, null)).toEqual({ body: TEMPLATE, source: "template", model: null, promptVersion: null, failure: "no model configured" });
  });

  it("keeps a draft that passes the validator", async () => {
    const llm = vi.fn().mockResolvedValue(result(GOOD));
    expect(await generateRecap(facts, llm)).toEqual({ body: GOOD, source: "llm", model: "openai/gpt-oss-120b", promptVersion: 1, failure: null });
    expect(llm).toHaveBeenCalledTimes(1);
  });

  it("retries once with the failure reason, then keeps the second draft", async () => {
    const llm = vi.fn().mockResolvedValueOnce(result(MADE_UP)).mockResolvedValueOnce(result(GOOD));
    const out = await generateRecap(facts, llm);
    expect(out.source).toBe("llm");
    expect(out.body).toBe(GOOD);
    const retryMessages = llm.mock.calls[1][0] as ChatMessage[];
    expect(retryMessages[1].content).toContain("$275 isn't in the facts");
  });

  it("falls back to the template when both drafts fail", async () => {
    const llm = vi.fn().mockResolvedValue(result(MADE_UP));
    expect(await generateRecap(facts, llm)).toEqual({ body: TEMPLATE, source: "template", model: null, promptVersion: null, failure: "$275 isn't in the facts" });
    expect(llm).toHaveBeenCalledTimes(2);
  });

  it("falls back to the template when the provider fails", async () => {
    const llm = vi.fn().mockRejectedValue(new LlmError("rate_limited", "openai/gpt-oss-20b is rate limited", 429));
    expect(await generateRecap(facts, llm)).toMatchObject({ body: TEMPLATE, source: "template", failure: "openai/gpt-oss-20b is rate limited" });
    expect(llm).toHaveBeenCalledTimes(1);
  });

  it("doesn't swallow programming errors", async () => {
    const llm = vi.fn().mockRejectedValue(new TypeError("boom"));
    await expect(generateRecap(facts, llm)).rejects.toThrow("boom");
  });
});
