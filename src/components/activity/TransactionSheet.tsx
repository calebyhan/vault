"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  applyRule,
  getTransaction,
  restoreRules,
  setCategory,
  setCountsAs,
  setNote,
  setRefundExpected,
  similarTo,
  type TxDetail,
} from "@/app/(tabs)/activity/actions";
import { categoryLabel, PFC_PRIMARIES, TRANSFER_CATEGORIES } from "@/lib/activity/categories";
import { REFUND_WAITS, refundLine } from "@/lib/activity/refund-text";
import type { TxKind } from "@/lib/finance/classify";
import { filterHref, merchantHref, parseActivityParams } from "@/lib/activity/params";
import { formatCents } from "@/lib/finance/money";
import { shortDate, weekdayDate } from "@/lib/format/date-key";
import type { Toast } from "./UndoToast";

const button = "inline-flex min-h-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised px-4 text-secondary font-medium disabled:opacity-60";

type RulePrompt = { category: string; similar: string[] | null; chosen: string[] };

let toastSeq = 0;

/** Whether a transaction counts as spending (outflow) or income (inflow). */
function CountsAs({ outflow, countsNow, onChange }: { outflow: boolean; countsNow: boolean; onChange: (value: boolean) => void }) {
  const options = [
    { label: outflow ? "Spending" : "Income", value: true },
    { label: outflow ? "Not spending" : "Not income", value: false },
  ];
  return (
    <fieldset className="mt-4">
      <legend className="text-body">Counts as</legend>
      <div className="mt-1 flex flex-wrap gap-x-6">
        {options.map((option) => (
          <label key={option.label} className="flex min-h-11 items-center gap-2 text-body">
            <input
              type="radio"
              name="counts-as"
              className="h-5 w-5 accent-intaglio"
              checked={option.value === countsNow}
              onChange={() => onChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Reports a save and offers its Undo (see `settle` in TransactionSheet). */
type Settle = (ok: boolean, failure: string, success: string, revert: () => Promise<{ ok: boolean }>) => Promise<void>;

/** Whether I'm expecting money back, by when, and where that stands. */
function RefundControl({ tx, busy, whileBusy, settle }: { tx: TxDetail; busy: boolean; whileBusy: <T>(run: () => Promise<T>) => Promise<T>; settle: Settle }) {
  const { id, refund } = tx;
  // Money moved or paid to a card doesn't get refunded.
  if (tx.amountCents <= 0 || (!refund && TRANSFER_CATEGORIES.has(tx.category ?? ""))) return null;

  async function onChange(days: 7 | 14 | 30 | null) {
    const before = refund?.expectedBy ?? null;
    const { ok } = await whileBusy(() => setRefundExpected(id, days === null ? { by: null } : { days }));
    const success = days === null ? "Not waiting for a refund." : "Refund expected.";
    await settle(ok, "Couldn’t save that. Try again.", success, () => setRefundExpected(id, { by: before }));
  }

  return (
    <div className="mt-4">
      <label htmlFor="tx-refund" className="text-body">
        Refund
      </label>
      <select
        id="tx-refund"
        value={refund ? "by" : ""}
        disabled={busy}
        onChange={(e) => onChange(e.target.value === "" ? null : (Number(e.target.value) as 7 | 14 | 30))}
        aria-describedby="tx-refund-status"
        className="mt-1 min-h-11 w-full rounded-[10px] border border-button-edge bg-raised px-3 text-body"
      >
        <option value="">Not expecting one</option>
        {refund && <option value="by">Expected by {shortDate(refund.expectedBy)}</option>}
        {REFUND_WAITS.map((w) => (
          <option key={w.days} value={w.days}>
            {w.label}
          </option>
        ))}
      </select>
      <p id="tx-refund-status" className="text-secondary text-ink-soft">
        {refund ? refundLine(refund) : ""}
      </p>
      {refund?.maybe && (
        <button type="button" className={`${button} mt-2`} disabled={busy} onClick={() => onChange(null)}>
          That was the refund
        </button>
      )}
    </div>
  );
}

/** "Use this category for every <merchant> charge?" and its similar-merchant checklist. */
function RulePanel({
  prompt,
  merchant,
  busy,
  onChange,
  onWantAll,
  onApply,
}: {
  prompt: RulePrompt;
  merchant: string;
  busy: boolean;
  onChange: (p: RulePrompt | null) => void;
  onWantAll: () => void;
  onApply: (chosen: string[]) => void;
}) {
  const { similar, chosen } = prompt;
  const picked = new Set(chosen);
  return (
    <div className="mt-3 rounded-xl border border-rule p-3">
      <p className="text-body">
        Use {categoryLabel(prompt.category)} for every {merchant} charge?
      </p>
      {similar === null ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => onChange(null)}>
            Just this one
          </button>
          <button type="button" className={button} disabled={busy} onClick={onWantAll}>
            All {merchant}
          </button>
        </div>
      ) : (
        <fieldset className="mt-2">
          <legend className="text-secondary text-ink-soft">
            Also {similar.length} similar merchant{similar.length === 1 ? "" : "s"}
          </legend>
          {similar.map((key) => (
            <label key={key} className="flex min-h-11 items-center gap-3 text-body">
              <input
                type="checkbox"
                className="h-5 w-5 accent-intaglio"
                checked={picked.has(key)}
                onChange={(e) => onChange({ ...prompt, chosen: e.target.checked ? [...chosen, key] : chosen.filter((k) => k !== key) })}
              />
              <span className="text-condensed">{key}</span>
            </label>
          ))}
          <button type="button" className={`${button} mt-2`} disabled={busy} onClick={() => onApply(chosen)}>
            Apply to {1 + chosen.length} merchant{chosen.length === 0 ? "" : "s"}
          </button>
        </fieldset>
      )}
    </div>
  );
}

/** Amount, dates and account: the facts the sheet shows but doesn't edit. */
function TxFacts({ tx, outflow }: { tx: TxDetail; outflow: boolean }) {
  // The day it was made, as the list dates it; the bank's own day when that's different.
  const posted = tx.authorizedDate && tx.authorizedDate !== tx.date ? `, posted ${weekdayDate(tx.date)}` : "";
  return (
    <>
      <p className="text-wide text-[2rem] font-[760] leading-tight tabular-nums">
        {outflow ? "" : "+"}
        {formatCents(Math.abs(tx.amountCents), { dollars: true })}
      </p>
      <p className="text-secondary text-ink-soft">
        {weekdayDate(tx.authorizedDate ?? tx.date)}
        {posted}
      </p>
      <p className="text-secondary text-ink-soft">
        {tx.account}
        {tx.pending ? ", pending" : ""}
      </p>
    </>
  );
}

/** The bank's own description and the way to every charge from this merchant. */
function TxFooter({ tx, onLeave }: { tx: TxDetail; onLeave: () => void }) {
  const link = "inline-flex min-h-11 items-center text-body font-medium text-intaglio underline underline-offset-4";
  return (
    <>
      {tx.bankDescription && (
        <p className="mt-4 text-secondary text-ink-soft">
          Bank description <span className="text-condensed text-ink">{tx.bankDescription}</span>
        </p>
      )}
      {tx.merchantKey && (
        <div className="mt-4 flex flex-wrap gap-x-6">
          <Link href={filterHref(parseActivityParams({}), { merchant: tx.merchantKey })} onClick={onLeave} className={link}>
            See all {tx.merchant} charges
          </Link>
          {tx.amountCents > 0 && (
            <Link href={merchantHref(tx.merchantKey)} className={link}>
              Spending over time
            </Link>
          )}
        </div>
      )}
    </>
  );
}

/** Loads the transaction and its note draft; refresh reloads it after an edit, and the page behind it. */
function useTransaction(id: string) {
  const router = useRouter();
  const [tx, setTx] = useState<TxDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNoteText] = useState("");

  useEffect(() => {
    let live = true;
    getTransaction(id).then((detail) => {
      if (!live) return;
      if (detail) {
        setTx(detail);
        setNoteText(detail.note);
      } else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [id]);

  const refresh = async () => {
    const fresh = await getTransaction(id);
    if (fresh) setTx(fresh);
    router.refresh();
  };

  return { tx, failed, note, setNoteText, refresh };
}

/** The transaction sheet (plan: Activity → Transaction sheet). Every edit saves at once, with Undo. */
export function TransactionSheet({
  id,
  kind,
  onClose,
  onToast,
  children,
}: {
  id: string;
  kind: TxKind;
  onClose: () => void;
  onToast: (t: Toast) => void;
  /** The undo toast, rendered inside the modal so it isn't inert. */
  children?: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { tx, failed, note, setNoteText, refresh } = useTransaction(id);
  const [prompt, setPrompt] = useState<RulePrompt | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const toast = (text: string, undo?: () => Promise<boolean>) => onToast({ id: ++toastSeq, text, undo });

  /** After a save: report a failure, or refresh and offer Undo (which reverts, then refreshes). */
  async function settle(ok: boolean, failure: string, success: string, revert: () => Promise<{ ok: boolean }>, onUndone?: () => void) {
    if (!ok) return toast(failure);
    await refresh();
    toast(success, async () => {
      const undone = (await revert()).ok;
      if (undone) {
        onUndone?.();
        await refresh();
      }
      return undone;
    });
  }

  async function whileBusy<T>(run: () => Promise<T>): Promise<T> {
    setBusy(true);
    try {
      return await run();
    } finally {
      setBusy(false);
    }
  }

  async function changeCategory(category: string) {
    if (!tx || category === tx.category) return;
    const previousOverride = tx.categorySource === "Changed by you" ? tx.category : null;
    const ok = await whileBusy(async () => (await setCategory(tx.id, category)).ok);
    await settle(ok, "Couldn’t change the category. Try again.", "Category changed.", () => setCategory(tx.id, previousOverride));
    if (ok && tx.merchantKey) setPrompt({ category, similar: null, chosen: [] });
  }

  async function wantAll() {
    if (!tx?.merchantKey || !prompt) return;
    const similar = await similarTo(tx.merchantKey);
    if (similar.length === 0) return applyAll([tx.merchantKey], prompt.category);
    setPrompt({ ...prompt, similar });
  }

  async function applyAll(keys: string[], category: string) {
    const result = await whileBusy(() => applyRule(keys, category));
    setPrompt(null);
    const scope = keys.length === 1 ? `every ${tx!.merchant} charge` : `${keys.length} merchants`;
    await settle(result.ok, "Couldn’t save the rule. Try again.", `${categoryLabel(category)} for ${scope}.`, () =>
      restoreRules(result.previous)
    );
  }

  async function saveNote() {
    if (!tx || note.trim() === tx.note.trim()) return;
    const before = tx.note;
    const ok = (await setNote(tx.id, note)).ok;
    await settle(ok, "Couldn’t save the note. Try again.", "Note saved.", () => setNote(tx.id, before), () => setNoteText(before));
  }

  async function countsAs(field: "spending" | "income", value: boolean | null) {
    if (!tx) return;
    const before = field === "spending" ? tx.spendingOverride : tx.incomeOverride;
    const ok = (await setCountsAs(tx.id, field, value)).ok;
    const success = value === false ? `Not counted as ${field}.` : `Counted as ${field}.`;
    await settle(ok, "Couldn’t save that. Try again.", success, () => setCountsAs(tx.id, field, before));
  }

  const close = () => {
    ref.current?.close();
    onClose();
  };
  const outflow = (tx?.amountCents ?? 0) > 0;
  const countsField = outflow ? "spending" : "income";
  const override = outflow ? tx?.spendingOverride : tx?.incomeOverride;
  // With no override, show how it counts today (a move between my own accounts isn't income).
  const countsNow = override ?? (outflow ? kind === "spending" : kind === "income");

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="tx-sheet-title"
      className="sheet m-0 mt-auto max-h-[90dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border border-rule bg-raised p-6 text-ink backdrop:bg-scrim sm:m-auto sm:max-w-md sm:rounded-2xl"
    >
      <div className="flex items-start justify-between gap-4">
        <h2 id="tx-sheet-title" className="text-condensed text-section font-semibold">
          {tx?.merchant ?? (failed ? "Transaction" : "Loading…")}
        </h2>
        <button type="button" onClick={close} className="inline-flex min-h-11 items-center text-secondary font-medium text-intaglio">
          Close
        </button>
      </div>
      {failed && <p className="mt-2 text-body text-alert">Couldn’t load this transaction.</p>}
      {tx && (
        <div className="mt-2">
          <TxFacts tx={tx} outflow={outflow} />

          <div className="mt-5">
            <label htmlFor="tx-category" className="text-body">
              Category
            </label>
            <select
              id="tx-category"
              value={tx.category ?? ""}
              disabled={busy}
              onChange={(e) => changeCategory(e.target.value)}
              aria-describedby="tx-category-source"
              className="mt-1 min-h-11 w-full rounded-[10px] border border-button-edge bg-raised px-3 text-body"
            >
              {tx.category === null && <option value="">Uncategorized</option>}
              {PFC_PRIMARIES.map((c) => (
                <option key={c} value={c}>
                  {categoryLabel(c)}
                </option>
              ))}
            </select>
            <p id="tx-category-source" className="text-secondary text-ink-soft">
              {tx.categorySource}
            </p>
          </div>

          {prompt && tx.merchantKey && (
            <RulePanel
              prompt={prompt}
              merchant={tx.merchant}
              busy={busy}
              onChange={setPrompt}
              onWantAll={wantAll}
              onApply={(chosen) => applyAll([tx.merchantKey!, ...chosen], prompt.category)}
            />
          )}

          <div className="mt-5">
            <label htmlFor="tx-note" className="text-body">
              Note
            </label>
            <textarea
              id="tx-note"
              value={note}
              maxLength={500}
              rows={2}
              onChange={(e) => setNoteText(e.target.value)}
              onBlur={saveNote}
              placeholder="Add a note"
              className="mt-1 w-full rounded-[10px] border border-button-edge bg-raised px-3 py-2 text-body"
            />
          </div>

          <CountsAs outflow={outflow} countsNow={countsNow} onChange={(value) => countsAs(countsField, value)} />

          <RefundControl tx={tx} busy={busy} whileBusy={whileBusy} settle={settle} />

          <TxFooter tx={tx} onLeave={close} />
        </div>
      )}
      {children}
    </dialog>
  );
}
