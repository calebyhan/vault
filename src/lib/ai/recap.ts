import type { RecapFacts } from "@/lib/finance/recap-facts";
import { rankHighlights } from "./highlights";
import { LlmError, type ChatMessage, type ChatResult } from "./llm";
import { buildRecapMessages, PROMPT_VERSION } from "./prompts/recap";
import { recapTemplate } from "./recap-template";
import { validateRecap } from "./recap-validate";

// facts → highlights → model prose → validator, with the template on any failure (plan: Weekly
// recap → Pipeline). One retry carries the validator's reason; then the template is used.

export type RecapLlm = (messages: ChatMessage[]) => Promise<ChatResult>;

export type GeneratedRecap = {
  body: string;
  source: "llm" | "template";
  model: string | null;
  promptVersion: number | null;
  /** Why the template was used, for the log; null when the model's text was kept. */
  failure: string | null;
};

const ATTEMPTS = 2;

export async function generateRecap(facts: RecapFacts, llm: RecapLlm | null): Promise<GeneratedRecap> {
  const highlights = rankHighlights(facts);
  const template = (failure: string): GeneratedRecap => ({ body: recapTemplate(facts, highlights), source: "template", model: null, promptVersion: null, failure });
  if (!llm) return template("no model configured");

  let reason: string | undefined;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    let draft: ChatResult;
    try {
      draft = await llm(buildRecapMessages(facts, highlights, reason));
    } catch (error) {
      if (error instanceof LlmError) return template(error.message);
      throw error;
    }
    const check = validateRecap(draft.text, facts);
    if (check.ok) return { body: draft.text, source: "llm", model: draft.model, promptVersion: PROMPT_VERSION, failure: null };
    reason = check.reason;
  }
  return template(reason!);
}
