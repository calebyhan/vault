import { NextResponse, type NextRequest } from "next/server";
import { decideAccess } from "@/lib/auth/access";
import { DEFAULT_NEXT_PATH, sanitizeNextPath } from "@/lib/auth/next-path";
import { getAllowedUserId, isProductionRuntime } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = sanitizeNextPath(searchParams.get("next"));

  // Supabase sends OAuth failures back as query params instead of a code.
  // Log the error fields only, never the code or any token.
  const providerError = searchParams.get("error");
  if (providerError) {
    console.error("[auth] sign-in provider returned an error", {
      error: providerError,
      errorCode: searchParams.get("error_code"),
      description: searchParams.get("error_description"),
    });
  } else if (!code) {
    console.error("[auth] callback reached without a code");
  }

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.error("[auth] code exchange failed", {
        name: error.name,
        status: error.status,
        code: error.code,
        message: error.message,
      });
    }

    if (!error) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      // Decide as for a protected page: `next` may itself be public (e.g. /login),
      // which would wave any user through.
      const decision = decideAccess({
        pathname: DEFAULT_NEXT_PATH,
        userId: user?.id ?? null,
        allowedUserId: getAllowedUserId(),
        isProduction: isProductionRuntime(),
      });

      if (user && decision.kind === "allow") {
        return NextResponse.redirect(`${origin}${next}`);
      }

      // Anyone but the one allowed user is signed out before they see a page.
      await supabase.auth.signOut();
      return redirectToLogin(origin, "not_allowed", next);
    }
  }

  return redirectToLogin(origin, "auth_callback_failed", next);
}

function redirectToLogin(origin: string, error: string, next: string) {
  const loginUrl = new URL("/login", origin);
  loginUrl.searchParams.set("error", error);
  if (next !== DEFAULT_NEXT_PATH) loginUrl.searchParams.set("next", next);
  return NextResponse.redirect(loginUrl);
}
