"use client";

import { useCallback, useEffect, useRef } from "react";

// Plaid Link from Plaid's CDN (no npm dependency). OAuth banks open in a pop-up on desktop and
// a new tab on mobile web, which works without a redirect_uri (Plaid OAuth guide, Dec 2026).
// Installed iOS PWAs aren't covered by Plaid's docs, so link real banks from a desktop browser.

const SCRIPT_SRC = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";

type PlaidMetadata = { institution?: { name: string; institution_id: string } | null; accounts?: unknown[] };
type PlaidHandler = { open: () => void; destroy: () => void };
type PlaidGlobal = {
  create: (config: {
    token: string;
    onSuccess: (publicToken: string, metadata: PlaidMetadata) => void;
    onExit: (error: { error_code?: string; display_message?: string | null } | null, metadata: unknown) => void;
  }) => PlaidHandler;
};

declare global {
  interface Window {
    Plaid?: PlaidGlobal;
  }
}

let scriptPromise: Promise<PlaidGlobal> | null = null;

function loadPlaid(): Promise<PlaidGlobal> {
  if (window.Plaid) return Promise.resolve(window.Plaid);
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => (window.Plaid ? resolve(window.Plaid) : reject(new Error("Plaid Link didn’t load")));
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Plaid Link didn’t load"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export type LinkOutcome =
  | { kind: "success"; publicToken: string; institution: { id: string; name: string } | null }
  | { kind: "exit"; message: string | null };

/** Opens Link with a token and resolves when the person finishes or closes it. */
export function usePlaidLink() {
  const handlerRef = useRef<PlaidHandler | null>(null);

  useEffect(() => () => handlerRef.current?.destroy(), []);

  return useCallback(async (token: string): Promise<LinkOutcome> => {
    const Plaid = await loadPlaid();
    return new Promise((resolve) => {
      handlerRef.current?.destroy();
      handlerRef.current = Plaid.create({
        token,
        onSuccess: (publicToken, metadata) =>
          resolve({
            kind: "success",
            publicToken,
            institution: metadata.institution
              ? { id: metadata.institution.institution_id, name: metadata.institution.name }
              : null,
          }),
        onExit: (error) => resolve({ kind: "exit", message: error?.display_message ?? null }),
      });
      handlerRef.current.open();
    });
  }, []);
}
