import type { LlmConfig } from "@/lib/ai/llm";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function getSupabaseUrl() {
  // Read literally so Next inlines NEXT_PUBLIC_* values into the client bundle.
  const value = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!value) {
    throw new Error("Missing required environment variable: NEXT_PUBLIC_SUPABASE_URL");
  }
  return value;
}

export function getSupabasePublishableKey() {
  const value = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!value) {
    throw new Error("Missing required environment variable: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  }
  return value;
}

export function getSupabaseSecretKey() {
  return required("SUPABASE_SECRET_KEY");
}

export function getAppUrl() {
  const value = process.env.NEXT_PUBLIC_APP_URL;
  if (!value) {
    throw new Error("Missing required environment variable: NEXT_PUBLIC_APP_URL");
  }
  return value.replace(/\/$/, "");
}

/** The only user allowed past the proxy. Null until the first sign-in (see "First sign-in order"). */
export function getAllowedUserId(): string | null {
  const value = process.env.ALLOWED_USER_ID?.trim();
  return value ? value : null;
}

export function isProductionRuntime(): boolean {
  // NODE_ENV is "production" on every Vercel deployment, Preview included.
  return process.env.NODE_ENV === "production";
}

export type PlaidEnv = "sandbox" | "production";

/**
 * Plaid's environment. Production is refused anywhere but Vercel's production
 * environment, so a local `npm run dev` or a Preview deploy can never link a real
 * bank and use up one of the Trial plan's 10 Items.
 */
export function getPlaidEnv(): PlaidEnv {
  const value = process.env.PLAID_ENV;
  if (value === "sandbox") return "sandbox";
  if (value === "production") {
    if (process.env.VERCEL_ENV !== "production") {
      throw new Error(
        "PLAID_ENV=production is only allowed when VERCEL_ENV=production. Use PLAID_ENV=sandbox everywhere else."
      );
    }
    return "production";
  }
  throw new Error(`PLAID_ENV must be "sandbox" or "production" (got ${value ? `"${value}"` : "nothing"}).`);
}

/** The Plaid API host Link calls from the browser (Content-Security-Policy). Sandbox unless production is set. */
export function getPlaidLinkHost() {
  return process.env.PLAID_ENV === "production" ? "https://production.plaid.com" : "https://sandbox.plaid.com";
}

export function getPlaidClientId() {
  return required("PLAID_CLIENT_ID");
}

export function getPlaidSecret() {
  return required("PLAID_SECRET");
}

/** 32 random bytes, base64. Encrypts Plaid access tokens at rest (AES-256-GCM). */
export function getTokenEncryptionKey(): Buffer {
  const key = Buffer.from(required("TOKEN_ENCRYPTION_KEY"), "base64");
  if (key.length !== 32) {
    throw new Error(`TOKEN_ENCRYPTION_KEY must decode to 32 bytes (got ${key.length}).`);
  }
  return key;
}

/**
 * The recap's model provider (OpenAI-compatible; Groq to start). Null without LLM_API_KEY, so the
 * recap falls back to its template. LLM_FALLBACK_MODEL is tried once after a 429.
 */
export function getLlmConfig(): LlmConfig | null {
  if (!process.env.LLM_API_KEY) return null;
  return {
    baseUrl: required("LLM_BASE_URL").replace(/\/$/, ""),
    apiKey: required("LLM_API_KEY"),
    model: required("LLM_MODEL"),
    fallbackModel: process.env.LLM_FALLBACK_MODEL || null,
  };
}

export function getWebPushPublicKey() {
  return process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY ?? "";
}

export function getWebPushPrivateKey() {
  return process.env.WEB_PUSH_PRIVATE_KEY ?? "";
}

export function getWebPushSubject() {
  return process.env.WEB_PUSH_SUBJECT || `mailto:notifications@${new URL(getAppUrl()).hostname}`;
}

export function getCronSecret() {
  return process.env.CRON_SECRET ?? "";
}

/**
 * Pushes for lib/finance alerts (statement due, utilization, price, large charge, duplicate).
 * Off until Gate B is signed off: set ALERT_PUSHES=on in Vercel then. Connection alerts push regardless.
 */
export function alertPushesEnabled() {
  return process.env.ALERT_PUSHES === "on";
}

/** Weekly recap pushes. Off until 4 generated recaps have been read: set RECAP_PUSHES=on in Vercel then. */
export function recapPushesEnabled() {
  return process.env.RECAP_PUSHES === "on";
}
