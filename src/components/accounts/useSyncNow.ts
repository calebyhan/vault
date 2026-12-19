"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { syncOutcomeMessage, type SyncItemResult, type SyncMessage } from "@/lib/format/sync-outcome";

/** "Sync now", shared by Home's status line and Accounts: sync every connection, say how it went, refresh the page. */
export function useSyncNow() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<SyncMessage | null>(null);

  async function sync() {
    if (busy) return;
    setBusy(true);
    setMessage({ text: "Syncing…", error: false });
    try {
      const res = await fetch("/api/plaid/sync", { method: "POST" });
      if (!res.ok) {
        // An error body may carry { error }; a missing one gets the generic message.
        const failure = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(failure.error ?? "Sync didn’t finish. Try again.");
      }
      const body = (await res.json().catch(() => ({}))) as { results?: SyncItemResult[] };
      if (!body.results) throw new Error("Sync didn’t finish. Try again.");
      setMessage(syncOutcomeMessage(body.results));
      router.refresh();
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Sync didn’t finish. Try again.", error: true });
    } finally {
      setBusy(false);
    }
  }

  return { busy, message, sync };
}
