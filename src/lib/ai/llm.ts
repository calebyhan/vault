// One provider-agnostic chat call (plan: AI provider → Design so the provider doesn't matter): a
// plain fetch to an OpenAI-compatible /chat/completions, configured by env. No SDK, so switching
// providers is an env change. Groq's gpt-oss models get low reasoning effort and no reasoning text
// back; those parameters are only sent to gpt-oss, which other providers might reject.

const TIMEOUT_MS = 30_000;
const DEFAULT_TEMPERATURE = 0.3;

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type LlmConfig = { baseUrl: string; apiKey: string; model: string; fallbackModel: string | null };

export type ChatResult = { text: string; model: string; promptTokens: number | null; completionTokens: number | null };

/** responseFormat: OpenAI-style `response_format`, e.g. a strict json_schema (Groq supports it on gpt-oss). */
export type ChatOptions = { fetchImpl?: typeof fetch; maxTokens?: number; temperature?: number; responseFormat?: unknown };

export class LlmError extends Error {
  constructor(
    readonly kind: "rate_limited" | "http" | "network" | "bad_response",
    message: string,
    readonly status: number | null = null,
    readonly retryAfterSeconds: number | null = null
  ) {
    super(message);
    this.name = "LlmError";
  }
}

const isGptOss = (model: string) => model.startsWith("openai/gpt-oss");

export async function chat(messages: ChatMessage[], model: string, config: LlmConfig, options: ChatOptions = {}): Promise<ChatResult> {
  const { fetchImpl = fetch, maxTokens, temperature = DEFAULT_TEMPERATURE, responseFormat } = options;
  const body: Record<string, unknown> = { model, messages, temperature };
  if (maxTokens !== undefined) body.max_completion_tokens = maxTokens;
  if (responseFormat !== undefined) body.response_format = responseFormat;
  if (isGptOss(model)) {
    body.reasoning_effort = "low";
    body.include_reasoning = false;
  }

  let response: Response;
  try {
    response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${config.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new LlmError("network", `LLM request to ${model} failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (response.status === 429) {
    const retryAfter = Number(response.headers.get("retry-after"));
    throw new LlmError("rate_limited", `${model} is rate limited`, 429, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null);
  }
  if (!response.ok) throw new LlmError("http", `${model} answered ${response.status}`, response.status);

  const json = (await response.json().catch(() => null)) as {
    model?: string;
    choices?: { message?: { content?: string | null } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  } | null;
  const text = json?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new LlmError("bad_response", `${model} returned no text`, response.status);
  return {
    text,
    model: json?.model ?? model,
    promptTokens: json?.usage?.prompt_tokens ?? null,
    completionTokens: json?.usage?.completion_tokens ?? null,
  };
}

/** The configured model, then once on the fallback after a 429: Groq's limits are per model, so it has its own pool. */
export async function chatWithFallback(messages: ChatMessage[], config: LlmConfig, options: ChatOptions = {}): Promise<ChatResult> {
  try {
    return await chat(messages, config.model, config, options);
  } catch (error) {
    if (!(error instanceof LlmError) || error.kind !== "rate_limited" || !config.fallbackModel) throw error;
    return chat(messages, config.fallbackModel, config, options);
  }
}
