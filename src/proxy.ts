import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { decideAccess, isPublicPath } from "@/lib/auth/access";
import { getAllowedUserId, getPlaidLinkHost, getSupabasePublishableKey, getSupabaseUrl, isProductionRuntime } from "@/lib/env";
import { contentSecurityPolicy } from "@/lib/security/csp";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Webhook and cron routes verify their own credentials (Plaid JWT, cron bearer);
  // they never need the user's session, so skip the Supabase round trip.
  if (pathname.startsWith("/api/") && isPublicPath(pathname)) {
    return NextResponse.next({ request });
  }

  // Next reads the nonce from the request's policy and puts it on its own scripts; the browser
  // enforces the response's.
  const csp = contentSecurityPolicy({
    nonce: btoa(crypto.randomUUID()),
    supabaseUrl: getSupabaseUrl(),
    plaidHost: getPlaidLinkHost(),
    isDev: !isProductionRuntime(),
  });
  const proceed = () => {
    const headers = new Headers(request.headers);
    headers.set("content-security-policy", csp);
    const response = NextResponse.next({ request: { headers } });
    response.headers.set("content-security-policy", csp);
    return response;
  };

  let supabaseResponse = proceed();

  const supabase = createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = proceed();
        cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options));
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const decision = decideAccess({
    pathname,
    userId: user?.id ?? null,
    allowedUserId: getAllowedUserId(),
    isProduction: isProductionRuntime(),
  });

  switch (decision.kind) {
    case "allow":
      return supabaseResponse;

    case "unauthorized":
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

    case "login": {
      const url = request.nextUrl.clone();
      const next = `${pathname}${request.nextUrl.search}`;
      url.pathname = "/login";
      url.search = "";
      if (next !== "/" && next !== "/home") url.searchParams.set("next", next);
      return NextResponse.redirect(url);
    }

    case "forbidden": {
      await supabase.auth.signOut();
      const response = new NextResponse("This Vault is private. You have been signed out.", {
        status: 403,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
      });
      // Carry the cleared auth cookies from signOut() onto the 403.
      supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
      return response;
    }
  }
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|icons/|manifest.json|sw.js|offline.html).*)",
  ],
};
