import { createHash, timingSafeEqual } from "node:crypto";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/**
 * Checks `Authorization: Bearer <CRON_SECRET>` in constant time.
 * No secret configured: rejected in production, allowed in local dev (axis's rule).
 */
export function isCronAuthorized(header: string | null, secret: string, isProduction: boolean): boolean {
  if (!secret) return !isProduction;
  if (!header) return false;
  // Hashing both sides gives equal-length buffers, so timingSafeEqual never throws
  // and the comparison time doesn't reveal the secret's length.
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}
