/**
 * The proxy's allow-list, kept pure so it can be tested without Next or Supabase.
 * Vault is single-user: exactly one Supabase user id (ALLOWED_USER_ID) gets past it.
 */

const PUBLIC_EXACT = ["/login", "/auth/callback", "/api/plaid/webhook"];
const PUBLIC_PREFIXES = ["/api/cron/"];

export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export type AccessDecision =
  | { kind: "allow" }
  | { kind: "login" } // signed-out page request: redirect to /login
  | { kind: "unauthorized" } // signed-out API request: 401
  | { kind: "forbidden" }; // wrong user, or no allow-list in production: sign out + 403

export function decideAccess(input: {
  pathname: string;
  userId: string | null;
  allowedUserId: string | null;
  isProduction: boolean;
}): AccessDecision {
  const { pathname, userId, isProduction } = input;
  const allowedUserId = input.allowedUserId?.trim() || null;

  // Public routes authenticate themselves (webhook JWT, cron bearer) or are the sign-in flow.
  if (isPublicPath(pathname)) return { kind: "allow" };

  if (!userId) {
    return pathname.startsWith("/api/") ? { kind: "unauthorized" } : { kind: "login" };
  }

  if (!allowedUserId) {
    // Fail closed: a production deploy without the allow-list lets nobody in.
    return isProduction ? { kind: "forbidden" } : { kind: "allow" };
  }

  return userId === allowedUserId ? { kind: "allow" } : { kind: "forbidden" };
}
