// Gate A: secrets and server-only code never reach the browser.
// Pure helpers used by scripts/check-client-bundle.mjs (after `next build`) and by tests.

/** Names and markers that must never appear in client JavaScript. */
export const FORBIDDEN = [
  "TOKEN_ENCRYPTION_KEY",
  "PLAID_SECRET",
  "SUPABASE_SECRET_KEY",
  "WEB_PUSH_PRIVATE_KEY",
  "CRON_SECRET",
  "LLM_API_KEY",
  "access_token_enc",
  "aes-256-gcm",
  "webhook_verification_key",
];

export function findForbidden(text) {
  return FORBIDDEN.filter((marker) => text.includes(marker));
}

const SERVER_ONLY_IMPORTS = [/["']@\/lib\/plaid(\/[^"']*)?["']/, /["']@\/lib\/crypto(\/[^"']*)?["']/, /["']@\/lib\/supabase\/server["']/, /["']@\/lib\/notifications\/send["']/];

/** A "use client" module must not import server-only code. Returns the offending import lines. */
export function clientImportViolations(source) {
  if (!/^\s*["']use client["']/.test(source)) return [];
  return source
    .split("\n")
    .filter((line) => /^\s*import\b/.test(line) && !/^\s*import\s+type\b/.test(line))
    .filter((line) => SERVER_ONLY_IMPORTS.some((re) => re.test(line)));
}
