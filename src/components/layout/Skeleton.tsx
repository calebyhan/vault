// Loading placeholders (plan: M5, loading and error states). Static shapes in the unfilled-tick
// color, laid out like the page they stand in for, so nothing jumps when it arrives. They don't
// pulse (Motion: nothing animates by itself), and they appear only after a beat (.skeleton-body),
// so a fast load never flashes them.

/** One placeholder bar. Size it with height and width classes. */
export function Bar({ className = "" }: { className?: string }) {
  return <span className={`block rounded-[3px] bg-tick-empty ${className}`} />;
}

/** A tab while its data loads: the real title at once, the rest as placeholders, announced as busy. */
export function TabLoading({ label, title = true, children }: { label: string; title?: boolean; children: React.ReactNode }) {
  return (
    <div className="page-shell" aria-busy="true">
      <h1 className={title ? "text-wide text-[2rem] font-[760] leading-tight tracking-[-0.01em]" : "sr-only"}>{label}</h1>
      <p role="status" className="sr-only">
        Loading {label}…
      </p>
      <div aria-hidden="true" className="skeleton-body">
        {children}
      </div>
    </div>
  );
}

/** Ledger rows: a name with a line under it on the left, an amount on the right. */
export function LedgerRows({ count, first = false }: { count: number; first?: boolean }) {
  const widths = ["w-40", "w-28", "w-48", "w-32", "w-36", "w-24"];
  return (
    <ul className={first ? "" : "mt-2"}>
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex items-start justify-between gap-4 border-b border-rule-soft py-3 last:border-b-0">
          <span className="min-w-0">
            <Bar className={`h-4 ${widths[i % widths.length]} max-w-full`} />
            <Bar className="mt-2 h-3 w-24" />
          </span>
          <Bar className="h-4 w-14 shrink-0" />
        </li>
      ))}
    </ul>
  );
}

/**
 * A section the way pages draw one: a hairline, a heading, then its rows. `flush` when it heads a
 * desktop column that starts level with the page's first block, which has no hairline above it.
 */
export function SectionSkeleton({ rows, heading = "w-28", flush = false }: { rows: number; heading?: string; flush?: boolean }) {
  return (
    <div className={`mt-10 border-t border-rule pt-6 ${flush ? "wide:mt-6 wide:border-t-0 wide:pt-0" : ""}`}>
      <Bar className={`h-5 ${heading}`} />
      <LedgerRows count={rows} />
    </div>
  );
}
