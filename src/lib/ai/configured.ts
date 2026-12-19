import { getLlmConfig } from "@/lib/env";
import { chatWithFallback, type ChatMessage, type ChatResult } from "./llm";
import type { RecapLlm } from "./recap";

/** Same shape as lib/jobs/categorize's CategorizeLlm (kept here so lib/ai doesn't import lib/jobs). */
type CategorizeCall = (messages: ChatMessage[], responseFormat: unknown) => Promise<ChatResult>;

/** The recap's model call from env, or null (template only) when no provider is configured. */
export function configuredRecapLlm(): RecapLlm | null {
  const config = getLlmConfig();
  return config ? (messages) => chatWithFallback(messages, config, { maxTokens: 700 }) : null;
}

/** Categorization: deterministic, structured output, room for 50 answers plus low-effort reasoning. */
export function configuredCategorizeLlm(): CategorizeCall | null {
  const config = getLlmConfig();
  return config ? (messages, responseFormat) => chatWithFallback(messages, config, { maxTokens: 2_000, temperature: 0, responseFormat }) : null;
}
