"use client";

import { useEffect, useState } from "react";

export type Toast = { id: number; text: string; undo?: () => Promise<boolean> };

/** "Category changed. Undo": every edit saves at once, so every edit can be taken back. */
export function UndoToast({ toast, onDone }: { toast: Toast | null; onDone: () => void }) {
  const [undoing, setUndoing] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(onDone, 6000);
    return () => window.clearTimeout(timer);
  }, [toast, onDone]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4"
      style={{ bottom: "calc(var(--nav-h) + 1rem)" }}
    >
      {toast && (
        <div key={toast.id} className="pointer-events-auto flex items-center gap-4 rounded-xl bg-ink px-4 py-2 text-raised shadow-sm">
          <span className="text-secondary">{failed ? "Couldn’t undo. Try again." : toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              disabled={undoing}
              onClick={async () => {
                setUndoing(true);
                const ok = await toast.undo!();
                setUndoing(false);
                setFailed(!ok);
                if (ok) onDone();
              }}
              className="inline-flex min-h-11 items-center text-secondary font-semibold underline underline-offset-4"
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
