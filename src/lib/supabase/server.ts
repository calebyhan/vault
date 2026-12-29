import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { decideAccess } from "@/lib/auth/access";
import { DEFAULT_NEXT_PATH } from "@/lib/auth/next-path";
import { getAllowedUserId, getSupabasePublishableKey, getSupabaseSecretKey, getSupabaseUrl, isProductionRuntime } from "@/lib/env";

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    getSupabaseUrl(),
    getSupabasePublishableKey(),
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Server component context — cookies can't be set
          }
        },
      },
    }
  );
}

/**
 * Who is signed in: the allowed user or nobody. The proxy checks the allow-list first, but a server
 * action can be posted to a public page (/login) and Next forwards it, so the code behind every
 * page, route and action holds the same rule itself.
 */
export async function getSession() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const decision = decideAccess({
    pathname: DEFAULT_NEXT_PATH,
    userId: user?.id ?? null,
    allowedUserId: getAllowedUserId(),
    isProduction: isProductionRuntime(),
  });
  return { supabase, user: decision.kind === "allow" ? user : null };
}

export function createAdminClient() {
  return createSupabaseClient(getSupabaseUrl(), getSupabaseSecretKey(), {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
