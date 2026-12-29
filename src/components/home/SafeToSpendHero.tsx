"use client";

import { useRef } from "react";
import { Amount } from "@/components/money/Amount";
import { shortDate } from "@/lib/format/date-key";
import type { HomeView } from "@/lib/views/home";
import { Guilloche } from "./Guilloche";

type Ready = Extract<HomeView, { kind: "ready" }>;

const FILL = { comfortable: "bg-intaglio", tight: "bg-warn", short: "bg-alert" } as const;
const WORDS = { comfortable: "text-ink-soft", tight: "text-warn", short: "text-alert" } as const;
/** Labels closer than this (share of the strip's width) would collide, so only the first is named. */
const LABEL_GAP = 0.26;

function RunwayStrip({ strip, state }: { strip: Ready["strip"]; state: Ready["hero"]["state"] }) {
  const labelled: { day: number; label: string }[] = [];
  for (const notch of strip.notches) {
    const last = labelled.at(-1);
    if (labelled.length < 3 && (!last || (notch.day - last.day) / strip.ticks >= LABEL_GAP)) labelled.push(notch);
  }
  const at = (day: number) => `${((day + 0.5) / strip.ticks) * 100}%`;

  return (
    <div aria-hidden="true" className="mt-6">
      <div className="flex gap-[3px]">
        {Array.from({ length: strip.ticks }, (_, i) => (
          <span
            key={i}
            className={`h-7 flex-1 wide:h-12 rounded-[1px] ${i < strip.filled ? `${FILL[state]} runway-tick` : "bg-tick-empty"}`}
            style={{ "--i": i } as React.CSSProperties}
          />
        ))}
      </div>
      <div className="relative h-2">
        {strip.notches.map((n) => (
          <span key={`${n.day}-${n.label}`} className="absolute top-0 h-2 w-px bg-ink-soft" style={{ left: at(n.day) }} />
        ))}
      </div>
      <div className="relative h-5 text-caption text-ink-soft">
        {labelled.map((n) => (
          <span key={`${n.day}-${n.label}`} className="text-condensed absolute top-0 max-w-[26%] truncate" style={{ left: at(n.day) }}>
            {n.label}
          </span>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-caption text-ink-soft">
        <span>Today</span>
        <span>{strip.endLabel}</span>
      </div>
    </div>
  );
}

function Row({ label, cents, strong }: { label: string; cents: number; strong?: boolean }) {
  return (
    <li className={`flex items-baseline justify-between gap-4 py-2 ${strong ? "border-t border-rule font-semibold" : ""}`}>
      <span className="text-condensed min-w-0 truncate">{label}</span>
      <Amount cents={cents} />
    </li>
  );
}

export function SafeToSpendHero({
  hero,
  strip,
  breakdown,
  syncedAt,
}: Pick<Ready, "hero" | "strip" | "breakdown"> & { syncedAt: string | null }) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  return (
    <section aria-label="Safe to spend" className="relative mt-6">
      <Guilloche className="pointer-events-none absolute -right-10 -top-12 h-64 w-64 text-intaglio opacity-[0.14]" />
      <button
        type="button"
        onClick={() => dialogRef.current?.showModal()}
        className="relative block w-full rounded-xl text-left"
      >
        <p className={`text-wide text-hero font-[820] tracking-[-0.02em] tabular-nums ${hero.state === "short" ? "text-alert" : ""}`}>
          {hero.headline}
        </p>
        <p className={`mt-3 text-body ${WORDS[hero.state]}`}>{hero.words}</p>
        {hero.mayBeOff && <p className="mt-1 text-secondary text-warn">May be off until every connection is working again.</p>}
        <span className="sr-only"> Show how it adds up</span>
        {/* Keyed by the sync time: after a sync the strip remounts and its ticks fill again (Motion). */}
        <RunwayStrip key={syncedAt ?? "unsynced"} strip={strip} state={hero.state} />
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby="breakdown-title"
        className="sheet m-0 mt-auto w-full max-w-none rounded-t-2xl border border-rule bg-raised p-6 text-ink backdrop:bg-scrim sm:m-auto sm:max-w-md sm:rounded-2xl"
      >
        <h2 id="breakdown-title" className="text-section font-semibold">
          How safe to spend adds up
        </h2>
        <div className="mt-4 text-body">
          <p className="text-secondary text-ink-soft">Cash</p>
          <ul>
            {breakdown.cash.map((c) => (
              <Row key={c.label} label={c.label} cents={c.cents} />
            ))}
          </ul>
          <p className="mt-3 text-secondary text-ink-soft">Owed on cards, pending included</p>
          <ul>
            {breakdown.cards.map((c) => (
              <Row key={c.label} label={c.label} cents={-c.cents} />
            ))}
          </ul>
          <p className="mt-3 text-secondary text-ink-soft">Bills in the next 30 days</p>
          <ul>
            {breakdown.bills.length === 0 && <li className="py-2 text-ink-soft">None expected</li>}
            {breakdown.bills.map((b) => (
              <Row key={`${b.label}-${b.date}`} label={`${b.label}, ${shortDate(b.date)}`} cents={-b.cents} />
            ))}
          </ul>
          <ul className="mt-3">
            <Row label="Buffer" cents={-breakdown.bufferCents} />
            <Row label="Safe to spend" cents={breakdown.safeCents} strong />
          </ul>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="mt-5 inline-flex min-h-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised px-4 text-secondary font-medium"
        >
          Close
        </button>
      </dialog>
    </section>
  );
}
