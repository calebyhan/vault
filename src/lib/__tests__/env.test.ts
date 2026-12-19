import { afterEach, describe, expect, it, vi } from "vitest";
import { getAllowedUserId, getLlmConfig, getPlaidEnv, getTokenEncryptionKey } from "../env";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getPlaidEnv", () => {
  it("returns sandbox", () => {
    vi.stubEnv("PLAID_ENV", "sandbox");
    vi.stubEnv("VERCEL_ENV", "");
    expect(getPlaidEnv()).toBe("sandbox");
  });

  it("refuses production outside Vercel's production environment, so local dev can never spend a slot", () => {
    vi.stubEnv("PLAID_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "");
    expect(() => getPlaidEnv()).toThrow(/VERCEL_ENV=production/);

    vi.stubEnv("VERCEL_ENV", "preview");
    expect(() => getPlaidEnv()).toThrow(/VERCEL_ENV=production/);

    vi.stubEnv("VERCEL_ENV", "development");
    expect(() => getPlaidEnv()).toThrow(/VERCEL_ENV=production/);
  });

  it("allows production only when VERCEL_ENV=production", () => {
    vi.stubEnv("PLAID_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(getPlaidEnv()).toBe("production");
  });

  it("rejects unknown or missing values instead of guessing", () => {
    vi.stubEnv("PLAID_ENV", "development");
    expect(() => getPlaidEnv()).toThrow(/PLAID_ENV/);
    vi.stubEnv("PLAID_ENV", "Production");
    vi.stubEnv("VERCEL_ENV", "");
    expect(() => getPlaidEnv()).toThrow(/PLAID_ENV/);
    vi.stubEnv("PLAID_ENV", "");
    expect(() => getPlaidEnv()).toThrow(/PLAID_ENV/);
  });
});

describe("getAllowedUserId", () => {
  it("returns null when unset or blank", () => {
    vi.stubEnv("ALLOWED_USER_ID", "");
    expect(getAllowedUserId()).toBeNull();
    vi.stubEnv("ALLOWED_USER_ID", "   ");
    expect(getAllowedUserId()).toBeNull();
  });

  it("trims the value", () => {
    vi.stubEnv("ALLOWED_USER_ID", " abc \n");
    expect(getAllowedUserId()).toBe("abc");
  });
});

describe("getTokenEncryptionKey", () => {
  it("decodes a 32-byte base64 key", () => {
    vi.stubEnv("TOKEN_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
    const key = getTokenEncryptionKey();
    expect(key.length).toBe(32);
    expect(key[0]).toBe(7);
  });

  it("refuses a key of the wrong length", () => {
    vi.stubEnv("TOKEN_ENCRYPTION_KEY", Buffer.alloc(16).toString("base64"));
    expect(() => getTokenEncryptionKey()).toThrow(/32 bytes/);
  });

  it("refuses a missing key", () => {
    vi.stubEnv("TOKEN_ENCRYPTION_KEY", "");
    expect(() => getTokenEncryptionKey()).toThrow(/TOKEN_ENCRYPTION_KEY/);
  });
});

describe("alertPushesEnabled", () => {
  it("is off unless ALERT_PUSHES is exactly 'on' (Gate B sign-off turns it on)", async () => {
    const { alertPushesEnabled } = await import("../env");
    for (const [value, expected] of [[undefined, false], ["", false], ["true", false], ["ON", false], ["on", true]] as const) {
      if (value === undefined) vi.stubEnv("ALERT_PUSHES", undefined as unknown as string);
      else vi.stubEnv("ALERT_PUSHES", value);
      expect(alertPushesEnabled()).toBe(expected);
    }
  });
});

describe("getLlmConfig", () => {
  it("is null without an API key: the recap uses its template", () => {
    vi.stubEnv("LLM_API_KEY", "");
    expect(getLlmConfig()).toBeNull();
  });

  it("reads the provider, model and optional fallback model", () => {
    vi.stubEnv("LLM_API_KEY", "k");
    vi.stubEnv("LLM_BASE_URL", "https://api.groq.com/openai/v1/");
    vi.stubEnv("LLM_MODEL", "openai/gpt-oss-120b");
    vi.stubEnv("LLM_FALLBACK_MODEL", "");
    expect(getLlmConfig()).toEqual({ baseUrl: "https://api.groq.com/openai/v1", apiKey: "k", model: "openai/gpt-oss-120b", fallbackModel: null });
    vi.stubEnv("LLM_FALLBACK_MODEL", "openai/gpt-oss-20b");
    expect(getLlmConfig()?.fallbackModel).toBe("openai/gpt-oss-20b");
  });

  it("refuses a key without a provider or model", () => {
    vi.stubEnv("LLM_API_KEY", "k");
    vi.stubEnv("LLM_BASE_URL", "");
    vi.stubEnv("LLM_MODEL", "openai/gpt-oss-120b");
    expect(() => getLlmConfig()).toThrow(/LLM_BASE_URL/);
  });
});
