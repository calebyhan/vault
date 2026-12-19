"use client";

import { useEffect, useRef, useState } from "react";
import { offlineTitle } from "@/lib/format/offline";

const CHECK_TIMEOUT_MS = 4000;
const RECHECK_INTERVAL_MS = 15000;

// navigator.onLine only reflects whether a network interface is up, not real
// connectivity — it false-positives on VPNs, flaky WiFi, and captive portals.
// Confirm with an actual request before trusting an "offline" signal.
async function probeConnectivity(): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    await fetch("/manifest.json", {
      method: "HEAD",
      cache: "no-store",
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

export function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const offlineRef = useRef(false);

  // Not data loading: a connectivity probe tied to the online/offline events and a recheck timer,
  // with no response body; `cancelled` drops a result that lands after unmount.
  // react-doctor-disable-next-line react-doctor/no-fetch-in-effect
  useEffect(() => {
    let cancelled = false;
    let checking = false;

    const runCheck = async () => {
      if (checking) return;
      checking = true;
      const online = await probeConnectivity();
      checking = false;
      if (cancelled) return;

      // A new offline episode shows the notice again even if the last one was dismissed.
      if (!online && !offlineRef.current) setDismissed(false);
      offlineRef.current = !online;
      setIsOffline(!online);
    };

    runCheck();
    window.addEventListener("online", runCheck);
    window.addEventListener("offline", runCheck);

    const interval = setInterval(() => {
      if (offlineRef.current) runCheck();
    }, RECHECK_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.removeEventListener("online", runCheck);
      window.removeEventListener("offline", runCheck);
      clearInterval(interval);
    };
  }, []);

  if (!isOffline || dismissed) return null;

  const close = () => setDismissed(true);
  // Home stamps when it was rendered; offline, the page on screen is the cached copy, so its stamp
  // is how old the numbers are.
  const renderedAt = document.querySelector<HTMLElement>("[data-rendered-at]")?.dataset.renderedAt ?? null;
  const title = offlineTitle(renderedAt, new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);

  return (
    <dialog
      open
      aria-labelledby="offline-dialog-title"
      className="fixed inset-0 z-[100] m-0 flex h-full max-h-none w-full max-w-none items-end justify-center border-0 bg-ink/30 p-0 sm:items-center"
    >
      <div
        className="absolute inset-0"
        aria-hidden="true"
        onClick={close}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
      />
      <div className="relative z-10 mx-4 mb-[calc(var(--nav-h)+1rem)] w-full max-w-sm rounded-2xl border border-rule bg-raised p-5 sm:mb-0">
        <div className="flex items-center justify-between gap-4">
          <p id="offline-dialog-title" className="text-section font-semibold">
            {title}
          </p>
          <button
            type="button"
            onClick={close}
            aria-label="Close offline notice"
            className="flex size-11 items-center justify-center rounded-full text-ink-soft hover:text-ink"
          >
            <svg aria-hidden="true" viewBox="0 0 10 10" fill="none" className="size-3">
              <path d="M1 9L9 1M1 1l8 8" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <p className="mt-2 text-secondary text-ink-soft">
          Vault is showing what it last loaded. Balances and transactions update when you&apos;re back online.
        </p>
      </div>
    </dialog>
  );
}
