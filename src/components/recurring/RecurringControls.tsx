"use client";

import { useState, useTransition } from "react";
import { setAlias, setIncomeOverride, setStreamStatus } from "@/app/(tabs)/recurring/actions";

const pill = "inline-flex min-h-11 items-center rounded-[10px] border px-3 text-secondary font-medium";

/** Keep / Review for one stream. Review items appear in the weekly recap. Tapping the current choice clears it. */
export function StreamStatus({ streamId, label, status }: { streamId: string; label: string; status: "keep" | "review" | null }) {
  const [current, setCurrent] = useState(status);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  function choose(next: "keep" | "review") {
    const value = current === next ? null : next;
    const before = current;
    setCurrent(value);
    setFailed(false);
    startTransition(async () => {
      if (!(await setStreamStatus(streamId, value)).ok) {
        setCurrent(before);
        setFailed(true);
      }
    });
  }

  return (
    <div role="group" aria-label={`${label}: keep or review`} className="-ml-3 mt-1 flex flex-wrap items-center gap-1">
      {(["keep", "review"] as const).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={current === option}
          disabled={pending}
          onClick={() => choose(option)}
          className={`${pill} ${current === option ? "border-intaglio text-intaglio" : "border-transparent text-ink-soft"}`}
        >
          {current === option && <span aria-hidden="true">✓&nbsp;</span>}
          {option === "keep" ? "Keep" : "Review"}
        </button>
      ))}
      {failed && (
        <span role="status" className="text-secondary text-alert">
          Didn’t save. Try again.
        </span>
      )}
    </div>
  );
}

/** "Not income" / "Count as income" for one deposit. */
export function IncomeToggle({ txId, counted, label }: { txId: string; counted: boolean; label: string }) {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={pending}
        aria-label={counted ? `Mark ${label} as not income` : `Count ${label} as income`}
        onClick={() =>
          startTransition(async () => {
            setFailed(!(await setIncomeOverride(txId, counted ? false : null)).ok);
          })
        }
        className="inline-flex min-h-11 shrink-0 items-center text-secondary font-medium text-intaglio"
      >
        {counted ? "Not income" : "Count as income"}
      </button>
      {failed && (
        <span role="status" className="text-secondary text-alert">
          Didn’t save.
        </span>
      )}
    </>
  );
}

/** A name for a person-to-person source, so the recap (and other people's privacy) never needs the real one. */
export function AliasEditor({ merchantKey, alias, fallback }: { merchantKey: string; alias: string | null; fallback: string }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(alias ?? "");
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!editing) {
    return (
      <button type="button" onClick={() => setEditing(true)} className="inline-flex min-h-11 items-center text-secondary font-medium text-intaglio">
        {alias ? "Rename" : "Name this source"}
      </button>
    );
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const ok = (await setAlias(merchantKey, value)).ok;
          setFailed(!ok);
          if (ok) setEditing(false);
        });
      }}
    >
      <label className="sr-only" htmlFor={`alias-${merchantKey}`}>
        Name for {fallback}
      </label>
      <input
        id={`alias-${merchantKey}`}
        value={value}
        maxLength={40}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Parents"
        className="min-h-11 rounded-[10px] border border-button-edge bg-raised px-3 text-body"
      />
      <button type="submit" disabled={pending} className={`${pill} border-button-edge bg-raised text-ink`}>
        Save
      </button>
      <button type="button" onClick={() => setEditing(false)} className="inline-flex min-h-11 items-center text-secondary text-ink-soft">
        Cancel
      </button>
      {failed && (
        <span role="status" className="text-secondary text-alert">
          Didn’t save. Try again.
        </span>
      )}
    </form>
  );
}
