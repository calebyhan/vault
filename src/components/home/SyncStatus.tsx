"use client";

import { useSyncNow } from "@/components/accounts/useSyncNow";

/**
 * Home's status line as the Sync now control (plan: M5, sync from Home). "Synced 12 min ago" is the
 * question; tapping it is the answer. Its name is its visible text, in order (WCAG 2.5.3).
 */
export function SyncStatus({ text }: { text: string }) {
  const { busy, message, sync } = useSyncNow();
  // A finished sync's "Synced just now" would repeat the line itself; only news is worth a second line.
  const news = message && message.text !== "Synced just now." && message.text !== "Syncing…" ? message : null;

  return (
    <div>
      <button
        type="button"
        onClick={sync}
        disabled={busy}
        className="-my-2 inline-flex min-h-11 items-center gap-2 text-left text-secondary text-ink-soft"
      >
        <span>{text}</span>
        <span aria-hidden="true">·</span>
        <span className="font-medium text-intaglio">{busy ? "Syncing…" : "Sync now"}</span>
      </button>
      <p role="status" aria-live="polite" className={`text-secondary ${news?.error ? "text-alert" : "text-ink-soft"}`}>
        {news?.text}
      </p>
    </div>
  );
}
