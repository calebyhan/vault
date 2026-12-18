// No secrets in logs (plan: Security). Everything Plaid-related that reaches console.* goes
// through these helpers first.

const TOKEN_RE = /\b(?:access|public|link|processor)-(?:sandbox|production|development)-[A-Za-z0-9-]+/g;
const LONG_DIGITS_RE = /\b\d{8,}\b/g;
const SECRET_KEYS = /^(access_token|public_token|link_token|secret|client_secret|account|account_number|routing|wire_routing|password|authorization|plaid-secret)$/i;
const REDACTED = "[redacted]";

function redactString(value: string): string {
  return value.replace(TOKEN_RE, REDACTED).replace(LONG_DIGITS_RE, REDACTED);
}

export function redactSecrets(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === "string") return redactString(value);
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return "[circular]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item, seen));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, SECRET_KEYS.test(key) ? REDACTED : redactSecrets(item, seen)])
  );
}

export type PlaidErrorSummary = {
  status: number | null;
  type: string | null;
  code: string | null;
  message: string;
  requestId: string | null;
};

/**
 * The only safe way to log a Plaid SDK (axios) error: its `config.data` holds the request
 * body, access token included, so the error object itself must never be logged.
 */
export function plaidErrorSummary(err: unknown): PlaidErrorSummary {
  // New SDK (plaid ≥ 51): PlaidError { statusCode, body }. Legacy/axios: { response: { status, data } }.
  const sdk = err as { statusCode?: number; body?: unknown } | null;
  const response = (err as { response?: { status?: number; data?: Record<string, unknown> } } | null)?.response;
  const data = (sdk?.body && typeof sdk.body === "object" ? sdk.body : response?.data) as Record<string, unknown> | undefined;
  const status = sdk?.statusCode ?? response?.status ?? null;
  if (data && typeof data.error_code === "string") {
    return {
      status,
      type: typeof data.error_type === "string" ? data.error_type : null,
      code: data.error_code,
      message: redactString(String(data.error_message ?? "")),
      requestId: typeof data.request_id === "string" ? data.request_id : null,
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { status, type: null, code: null, message: redactString(message), requestId: null };
}
