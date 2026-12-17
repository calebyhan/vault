"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

const CLEAR_TIMEOUT_MS = 2000;

// Pages cached by the service worker hold financial data, so sign-out clears every cache.
async function clearServiceWorkerCaches(): Promise<void> {
  const controller = navigator.serviceWorker?.controller;
  if (!controller) return;
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(resolve, CLEAR_TIMEOUT_MS);
    navigator.serviceWorker.addEventListener("message", function onMessage(event) {
      if (event.data?.type !== "VAULT_CACHE_CLEARED") return;
      navigator.serviceWorker.removeEventListener("message", onMessage);
      clearTimeout(timeout);
      resolve();
    });
    controller.postMessage({ type: "CLEAR_VAULT_CACHE" });
  });
}

export function SignOutButton() {
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    await createClient().auth.signOut();
    await clearServiceWorkerCaches();
    // A full reload, not router.push: it also drops the client router cache and any
    // in-memory page data, so nothing financial survives sign-out.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  }

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={busy}
      className="mt-4 inline-flex min-h-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised px-4 text-secondary font-medium text-ink disabled:opacity-60"
    >
      {busy ? "Signing out…" : "Sign out"}
    </button>
  );
}
