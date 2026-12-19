"use client";

import { useRef, useState, useTransition } from "react";
import { regenerateRecap } from "@/app/(tabs)/home/actions";
import type { RecapCard as Card } from "@/lib/views/recap";

const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised px-4 text-secondary font-medium";

/** Home position 6 (plan: Weekly recap → Card). Sits on the ground like every Home section; only the numbers sheet floats. */
export function RecapCard({ card }: { card: Card }) {
  const [open, setOpen] = useState(true);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const regenerate = () =>
    startTransition(async () => {
      setMessage("");
      const result = await regenerateRecap(card.weekStart);
      setMessage(result.ok ? "Rewritten." : "Couldn’t rewrite it. Try again later.");
    });

  return (
    <section id="recap" aria-labelledby="recap-title" className="mt-10 scroll-mt-6 border-t border-rule pt-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="recap-title" className="text-section font-semibold">
          {card.heading}
        </h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="recap-body"
          onClick={() => setOpen((o) => !o)}
          className="min-h-11 text-secondary font-medium text-intaglio"
        >
          {open ? "Hide recap" : "Show recap"}
        </button>
      </div>

      <div id="recap-body" hidden={!open}>
        <p className={`max-w-prose text-body ${card.status === "incomplete" ? "text-ink-soft" : ""}`}>{card.body}</p>
        {card.footer && <p className="mt-2 text-secondary text-ink-soft">{card.footer}</p>}

        {card.status === "ready" && (
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" onClick={() => dialogRef.current?.showModal()} className={BUTTON}>
              See the numbers
            </button>
            <button type="button" onClick={regenerate} disabled={pending || card.regenerationsLeft === 0} className={`${BUTTON} disabled:opacity-50`}>
              {pending ? "Rewriting…" : `Regenerate (${card.regenerationsLeft} left)`}
            </button>
          </div>
        )}
        <p role="status" className="mt-2 text-secondary text-ink-soft">
          {message}
        </p>

        {card.earlier.length > 0 && (
          <details className="mt-4">
            <summary className="min-h-11 cursor-pointer py-2 text-secondary font-medium text-intaglio">Earlier recaps</summary>
            <ul>
              {card.earlier.map((e) => (
                <li key={e.weekStart} className="border-b border-rule-soft py-4 last:border-b-0">
                  <h3 className="text-body font-semibold">{e.heading}</h3>
                  <p className="mt-1 max-w-prose text-body">{e.body}</p>
                  {e.footer && <p className="mt-1 text-secondary text-ink-soft">{e.footer}</p>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="numbers-title"
        className="sheet m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border border-rule bg-raised p-6 text-ink backdrop:bg-ink/30 sm:m-auto sm:max-w-md sm:rounded-2xl"
      >
        <h2 id="numbers-title" className="text-section font-semibold">
          The numbers behind {card.heading.toLowerCase().startsWith("last week") ? "last week" : card.heading.replace(/^Week of /, "")}
        </h2>
        {card.numbers.map((section) => (
          <section key={section.title} aria-label={section.title} className="mt-4">
            <h3 className="text-secondary text-ink-soft">{section.title}</h3>
            <ul>
              {section.rows.map((row) => (
                <li key={`${row.label}-${row.note ?? ""}`} className="flex items-baseline justify-between gap-3 border-b border-rule-soft py-2 last:border-b-0">
                  <span className="text-condensed min-w-0 text-body">
                    {row.label}
                    {row.note && <span className="block text-secondary text-ink-soft">{row.note}</span>}
                  </span>
                  <span className="text-body tabular-nums">{row.value}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <button type="button" onClick={() => dialogRef.current?.close()} className={`${BUTTON} mt-5`}>
          Close
        </button>
      </dialog>
    </section>
  );
}
