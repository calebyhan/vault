// The page's Content-Security-Policy. Supabase's session cookies are readable by JavaScript (the
// browser client needs them), so this is what stands between an injected script and the session:
// only scripts carrying the request's nonce run, and the page can only talk to the hosts below.
// Plaid's part: https://plaid.com/docs/link/web/ (checked Dec 28, 2026).

const PLAID_CDN = "https://cdn.plaid.com";

export function contentSecurityPolicy(input: { nonce: string; supabaseUrl: string; plaidHost: string; isDev: boolean }): string {
  const { nonce, supabaseUrl, plaidHost, isDev } = input;
  return [
    "default-src 'self'",
    // strict-dynamic: a trusted script may load others, which is how usePlaidLink adds Plaid Link.
    // React needs eval in development only.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Inline styles come from React's style attributes and Plaid Link; they can't run code.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${new URL(supabaseUrl).origin} ${plaidHost}${isDev ? " ws:" : ""}`,
    `frame-src ${PLAID_CDN}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
