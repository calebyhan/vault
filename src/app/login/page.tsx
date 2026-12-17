"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { DEFAULT_NEXT_PATH, sanitizeNextPath } from "@/lib/auth/next-path";
import { createClient } from "@/lib/supabase/client";

const CALLBACK_ERRORS: Record<string, string> = {
  not_allowed: "That Google account doesn’t have access to this Vault. Sign in with the owner’s account.",
  auth_callback_failed: "Sign-in didn’t finish. Try again.",
};

function LoginForm() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const searchParams = useSearchParams();
  const next = sanitizeNextPath(searchParams.get("next"));
  const callbackError = searchParams.get("error");
  const visibleError =
    error || (callbackError ? (CALLBACK_ERRORS[callbackError] ?? CALLBACK_ERRORS.auth_callback_failed) : "");

  async function handleGoogleLogin() {
    setLoading(true);
    setError("");
    const callbackUrl = new URL("/auth/callback", location.origin);
    if (next !== DEFAULT_NEXT_PATH) callbackUrl.searchParams.set("next", next);
    try {
      const { error } = await createClient().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: callbackUrl.toString() },
      });
      if (error) throw error;
      // On success the browser leaves for Google, so the button stays in its loading state.
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t reach Google. Try again.");
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col justify-center px-6 py-16 sm:px-12">
      <div className="w-full max-w-sm">
        <h1 className="text-wide text-hero font-[820] tracking-[-0.02em]">Vault</h1>
        <p className="mt-3 text-body text-ink-soft">Sign in to see your accounts.</p>

        {visibleError && (
          <p role="alert" className="mt-8 text-secondary text-alert">
            {visibleError}
          </p>
        )}

        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="mt-8 flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-button-edge bg-raised px-5 text-body font-medium text-ink disabled:opacity-60"
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z" fill="#4285F4" />
            <path d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z" fill="#34A853" />
            <path d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z" fill="#FBBC05" />
            <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58Z" fill="#EA4335" />
          </svg>
          {loading ? "Opening Google…" : "Sign in with Google"}
        </button>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
