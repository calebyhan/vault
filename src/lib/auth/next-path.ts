export const DEFAULT_NEXT_PATH = "/home";

/** Only same-origin absolute paths survive; anything else becomes /home (open-redirect guard). */
export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/")) return DEFAULT_NEXT_PATH;
  // "//host" and "/\host" are both treated as protocol-relative URLs by browsers.
  if (raw.startsWith("//") || raw.startsWith("/\\")) return DEFAULT_NEXT_PATH;
  return raw;
}
