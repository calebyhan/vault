"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { loadMore } from "@/app/(tabs)/activity/actions";
import { Amount } from "@/components/money/Amount";
import { formatCents } from "@/lib/finance/money";
import type { ActivityDay } from "@/lib/activity/view";
import { TransactionSheet } from "./TransactionSheet";
import { UndoToast, type Toast } from "./UndoToast";

/** The ledger: days newest first, each row a button that opens the transaction sheet. */
export function ActivityList({
  days,
  cursor,
  params,
  filtered,
  focus = null,
}: {
  days: ActivityDay[];
  cursor: string | null;
  params: Record<string, string>;
  filtered: boolean;
  /** The transaction an alert opened Activity on (`?tx=`): its sheet starts open. */
  focus?: { id: string; kind: ActivityDay["rows"][number]["kind"] } | null;
}) {
  const router = useRouter();
  const [more, setMore] = useState<ActivityDay[]>([]);
  const [next, setNext] = useState(cursor);
  const [open, setOpen] = useState<{ id: string; kind: ActivityDay["rows"][number]["kind"] } | null>(focus);
  const [toast, setToast] = useState<Toast | null>(null);
  const [error, setError] = useState(false);
  const [loading, startLoading] = useTransition();
  const shownCursor = more.length ? next : cursor;
  const all = [...days, ...more];

  function closeSheet() {
    setOpen(null);
    // Drop ?tx= once its sheet closes, so a reload or Back doesn't open it again.
    if (focus && new URLSearchParams(window.location.search).has("tx")) {
      const qs = new URLSearchParams(params).toString();
      router.replace(qs ? `/activity?${qs}` : "/activity", { scroll: false });
    }
  }

  function loadNext() {
    if (!shownCursor) return;
    setError(false);
    startLoading(async () => {
      const page = await loadMore(params, shownCursor);
      if (!page) {
        setError(true);
        return;
      }
      setMore((prev) => [...prev, ...page.days]);
      setNext(page.nextCursor);
    });
  }

  return (
    <>
      {all.length === 0 && (
        <div className="mt-6">
          <p className="text-body text-ink-soft">{filtered ? "No transactions match these filters." : "Nothing synced yet."}</p>
          {filtered && (
            <Link href="/activity" className="mt-2 inline-flex min-h-11 items-center text-body font-medium text-intaglio underline underline-offset-4">
              Clear filters
            </Link>
          )}
        </div>
      )}
      {all.map((day) => (
        // Wide: the date and its total move to a gutter, and each transaction is one line of the ledger.
        <section key={day.date} aria-labelledby={`day-${day.date}`} className="mt-6 wide:grid wide:grid-cols-[7rem_minmax(0,1fr)] wide:gap-x-6 wide:border-t wide:border-rule wide:pt-1">
          <div className="flex items-baseline justify-between gap-4 border-b border-rule pb-1 wide:block wide:border-b-0 wide:py-2.5">
            <h2 id={`day-${day.date}`} className="text-secondary font-semibold">
              {day.heading}
            </h2>
            <p className="text-secondary tabular-nums text-ink-soft">{formatCents(day.spentCents, { dollars: true })}</p>
          </div>
          <ul>
            {day.rows.map((row) => (
              <li key={row.id} className="border-b border-rule-soft last:border-b-0">
                {/* Named by its own visible text, in order (WCAG 2.5.3); screen-reader-only commas and "in" make it a sentence. */}
                <button
                  type="button"
                  onClick={() => setOpen({ id: row.id, kind: row.kind })}
                  className={`flex min-h-11 w-full items-baseline justify-between gap-4 py-2 text-left wide:py-2.5 ${row.muted || row.pending ? "text-ink-soft" : ""}`}
                >
                  <span className="min-w-0 wide:grid wide:flex-1 wide:grid-cols-[2fr_3fr] wide:items-baseline wide:gap-x-6">
                    <span className="text-condensed block truncate text-body">
                      {row.merchant}
                      <span className="sr-only">,</span>
                    </span>
                    <span className="block truncate text-secondary text-ink-soft">
                      {row.detail}
                      <span className="sr-only">,</span>
                    </span>
                  </span>
                  <span className="shrink-0 text-right wide:flex wide:w-52 wide:flex-row-reverse wide:items-baseline wide:gap-x-4">
                    <span className="block text-body wide:min-w-20">
                      <Amount cents={row.amountCents} sign={row.inflow ? "always" : undefined} />
                      {row.inflow && <span className="sr-only"> in</span>}
                      {(row.pending || row.refund) && <span className="sr-only">,</span>}
                    </span>
                    {row.pending && (
                      <span className="block text-secondary text-ink-soft">
                        Pending
                        {row.refund && <span className="sr-only">,</span>}
                      </span>
                    )}
                    {row.refund && <span className="block text-secondary text-ink-soft">{row.refund}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {shownCursor && (
        <div className="mt-6">
          <button
            type="button"
            onClick={loadNext}
            disabled={loading}
            className="inline-flex min-h-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised px-4 text-secondary font-medium disabled:opacity-60"
          >
            {loading ? "Loading…" : "Load more"}
          </button>
          {error && (
            <p role="status" className="mt-2 text-secondary text-alert">
              Couldn’t load more. Try again.
            </p>
          )}
        </div>
      )}

      {/* A modal dialog makes the rest of the page inert, so while the sheet is open its toast lives inside it. */}
      {open && (
        <TransactionSheet id={open.id} kind={open.kind} onClose={closeSheet} onToast={setToast}>
          <UndoToast key={toast?.id ?? 0} toast={toast} onDone={() => setToast(null)} />
        </TransactionSheet>
      )}
      {!open && <UndoToast key={toast?.id ?? 0} toast={toast} onDone={() => setToast(null)} />}
    </>
  );
}
