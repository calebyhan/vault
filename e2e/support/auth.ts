import { createServerClient } from "@supabase/ssr";
import type { BrowserContext } from "@playwright/test";
import { E2E } from "./constants";

/**
 * Signs in with the local-only password provider and copies the exact session cookies
 * @supabase/ssr writes into the browser context. Google OAuth can't be automated.
 */
export async function signInAs(context: BrowserContext, user: { email: string; password: string }, baseURL: string) {
  const jar = new Map<string, string>();
  const supabase = createServerClient(E2E.supabaseUrl, E2E.publishableKey, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => jar.set(name, value)),
    },
  });

  const { error } = await supabase.auth.signInWithPassword(user);
  if (error) throw new Error(`E2E sign-in failed for ${user.email}: ${error.message}`);

  const { hostname } = new URL(baseURL);
  await context.addCookies(
    [...jar].map(([name, value]) => ({ name, value, domain: hostname, path: "/", sameSite: "Lax" as const }))
  );
}

export async function authCookieNames(context: BrowserContext): Promise<string[]> {
  return (await context.cookies()).filter((c) => c.name.startsWith("sb-") && c.value).map((c) => c.name);
}
