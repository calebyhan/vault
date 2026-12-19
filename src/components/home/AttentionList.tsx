"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { dismissAlert } from "@/app/(tabs)/home/actions";
import type { AttentionItem } from "@/lib/views/home";

function AlertText({ item, linked = false }: { item: AttentionItem; linked?: boolean }) {
  return (
    <>
      <span className={`block text-body ${linked ? "underline decoration-rule decoration-1 underline-offset-4 group-hover:decoration-intaglio" : ""}`}>
        {item.title}
      </span>
      {item.body && <span className="block text-secondary text-ink-soft">{item.body}</span>}
    </>
  );
}

/** Needs attention: the alert inbox. A row opens where the alert can be acted on; dismissing collapses it. */
export function AttentionList({ items }: { items: AttentionItem[] }) {
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const open = items.filter((i) => !gone.has(i.id));

  function dismiss(id: string) {
    setError(null);
    setLeaving((prev) => new Set(prev).add(id));
    // Let the row collapse (Motion: dismissing an alert collapses its row), then drop it.
    window.setTimeout(() => setGone((prev) => new Set(prev).add(id)), 200);
    startTransition(async () => {
      const result = await dismissAlert(id);
      if (!result.ok) {
        const restore = (prev: Set<string>) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        };
        setLeaving(restore);
        setGone(restore);
        setError("Couldn’t dismiss that. Try again.");
      }
    });
  }

  if (open.length === 0 && !error) return null;

  return (
    <section
      id="attention"
      aria-labelledby="attention-title"
      className="mt-10 border-t border-rule pt-6"
    >
      <h2 id="attention-title" className="text-section font-semibold">
        Needs attention
      </h2>
      <ul className="mt-2">
        {open.map((item) => (
          <li
            key={item.id}
            className={`grid transition-[grid-template-rows,opacity] duration-200 ${leaving.has(item.id) ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]"}`}
          >
            <div className="flex min-h-0 items-start justify-between gap-4 overflow-hidden border-b border-rule-soft py-3">
              {item.href ? (
                // The whole text is the link, so it's a big target; its name is the title and body as shown.
                <Link href={item.href} className="group min-w-0 py-0.5">
                  <AlertText item={item} linked />
                </Link>
              ) : (
                <div className="min-w-0">
                  <AlertText item={item} />
                </div>
              )}
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label={`Dismiss: ${item.title}`}
                className="inline-flex min-h-11 shrink-0 items-center text-secondary font-medium text-intaglio"
              >
                Dismiss
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p
        role="status"
        aria-live="polite"
        className="min-h-[1.45em] text-secondary text-alert"
      >
        {error}
      </p>
    </section>
  );
}
