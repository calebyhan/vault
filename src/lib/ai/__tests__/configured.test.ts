import { afterEach, describe, expect, it, vi } from "vitest";
import { configuredCategorizeLlm, configuredRecapLlm } from "@/lib/ai/configured";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("configuredRecapLlm", () => {
  it("is null without a provider, so the recap uses its template", () => {
    vi.stubEnv("LLM_API_KEY", "");
    expect(configuredRecapLlm()).toBeNull();
  });

  it("calls the configured model with a cap on output", async () => {
    vi.stubEnv("LLM_API_KEY", "k");
    vi.stubEnv("LLM_BASE_URL", "https://llm.test/v1");
    vi.stubEnv("LLM_MODEL", "openai/gpt-oss-120b");
    vi.stubEnv("LLM_FALLBACK_MODEL", "");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "Text." } }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const llm = configuredRecapLlm()!;
    expect((await llm([{ role: "user", content: "hi" }])).text).toBe("Text.");
    expect(fetchMock.mock.calls[0][0]).toBe("https://llm.test/v1/chat/completions");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ model: "openai/gpt-oss-120b", max_completion_tokens: 700 });
  });

  it("categorizes at temperature 0 with the structured format", async () => {
    vi.stubEnv("LLM_API_KEY", "k");
    vi.stubEnv("LLM_BASE_URL", "https://llm.test/v1");
    vi.stubEnv("LLM_MODEL", "openai/gpt-oss-120b");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await configuredCategorizeLlm()!([{ role: "user", content: "hi" }], { type: "json_schema" });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ temperature: 0, max_completion_tokens: 2000, response_format: { type: "json_schema" } });
    vi.stubEnv("LLM_API_KEY", "");
    expect(configuredCategorizeLlm()).toBeNull();
  });
});
