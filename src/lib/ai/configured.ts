import { getLlmConfig } from "@/lib/env";
import { chatWithFallback } from "./llm";
import type { RecapLlm } from "./recap";

/** The recap's model call from env, or null (template only) when no provider is configured. */
export function configuredRecapLlm(): RecapLlm | null {
  const config = getLlmConfig();
  return config ? (messages) => chatWithFallback(messages, config, { maxTokens: 700 }) : null;
}
