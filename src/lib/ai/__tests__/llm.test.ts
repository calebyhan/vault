import { describe, expect, it, vi } from "vitest";
import { chat, chatWithFallback, LlmError, type LlmConfig } from "@/lib/ai/llm";

const CONFIG: LlmConfig = { baseUrl: "https://llm.test/openai/v1", apiKey: "test-key", model: "openai/gpt-oss-120b", fallbackModel: "openai/gpt-oss-20b" };
const MESSAGES = [
  { role: "system" as const, content: "sys" },
  { role: "user" as const, content: "hi" },
];

function reply(content: string | null, status = 200, headers: Record<string, string> = {}) {
  const body = status === 200 ? { model: "openai/gpt-oss-120b", choices: [{ message: { content } }], usage: { prompt_tokens: 900, completion_tokens: 150 } } : { error: { message: "nope" } };
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

describe("chat", () => {
  it("posts an OpenAI-compatible request, with Groq's reasoning settings for gpt-oss", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply("Hello."));
    const result = await chat(MESSAGES, CONFIG.model, CONFIG, { fetchImpl, maxTokens: 600 });

    expect(result).toEqual({ text: "Hello.", model: "openai/gpt-oss-120b", promptTokens: 900, completionTokens: 150 });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://llm.test/openai/v1/chat/completions");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ authorization: "Bearer test-key", "content-type": "application/json" });
    expect(JSON.parse(init.body)).toEqual({
      model: "openai/gpt-oss-120b",
      messages: MESSAGES,
      max_completion_tokens: 600,
      temperature: 0.3,
      reasoning_effort: "low",
      include_reasoning: false,
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("leaves the reasoning settings out for other models, so another provider doesn't reject them", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply("Hello."));
    await chat(MESSAGES, "mistral-small", CONFIG, { fetchImpl });
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body).not.toHaveProperty("reasoning_effort");
    expect(body).not.toHaveProperty("include_reasoning");
  });

  it("passes a structured-output format and temperature through", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply("{}"));
    const responseFormat = { type: "json_schema", json_schema: { name: "x", strict: true, schema: { type: "object" } } };
    await chat(MESSAGES, CONFIG.model, CONFIG, { fetchImpl, responseFormat, temperature: 0 });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toMatchObject({ response_format: responseFormat, temperature: 0 });
  });

  it("trims the text", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply("  Hello.\n"));
    expect((await chat(MESSAGES, CONFIG.model, CONFIG, { fetchImpl })).text).toBe("Hello.");
  });

  it("turns a 429 into a rate-limit error carrying retry-after", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply(null, 429, { "retry-after": "7" }));
    await expect(chat(MESSAGES, CONFIG.model, CONFIG, { fetchImpl })).rejects.toMatchObject({ kind: "rate_limited", status: 429, retryAfterSeconds: 7 });
  });

  it("reports other HTTP failures with their status, never the key", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply(null, 401));
    const error = await chat(MESSAGES, CONFIG.model, CONFIG, { fetchImpl }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject({ kind: "http", status: 401 });
    expect(String((error as Error).message)).not.toContain("test-key");
  });

  it("rejects an empty reply", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply(""));
    await expect(chat(MESSAGES, CONFIG.model, CONFIG, { fetchImpl })).rejects.toMatchObject({ kind: "bad_response" });
    const noChoices = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    await expect(chat(MESSAGES, CONFIG.model, CONFIG, { fetchImpl: noChoices })).rejects.toMatchObject({ kind: "bad_response" });
  });

  it("wraps network failures and timeouts", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    await expect(chat(MESSAGES, CONFIG.model, CONFIG, { fetchImpl })).rejects.toMatchObject({ kind: "network" });
  });
});

describe("chatWithFallback", () => {
  it("retries once on the fallback model after a 429 (limits are per model)", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(reply(null, 429)).mockResolvedValueOnce(reply("From 20b."));
    const result = await chatWithFallback(MESSAGES, CONFIG, { fetchImpl });
    expect(result.text).toBe("From 20b.");
    expect(fetchImpl.mock.calls.map((c) => JSON.parse(c[1].body).model)).toEqual(["openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
  });

  it("doesn't fall back on other errors, or without a fallback model", async () => {
    const http = vi.fn().mockResolvedValue(reply(null, 500));
    await expect(chatWithFallback(MESSAGES, CONFIG, { fetchImpl: http })).rejects.toMatchObject({ kind: "http" });
    expect(http).toHaveBeenCalledTimes(1);

    const limited = vi.fn().mockResolvedValue(reply(null, 429));
    await expect(chatWithFallback(MESSAGES, { ...CONFIG, fallbackModel: null }, { fetchImpl: limited })).rejects.toMatchObject({ kind: "rate_limited" });
    expect(limited).toHaveBeenCalledTimes(1);
  });
});
