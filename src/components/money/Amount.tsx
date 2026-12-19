import { splitCents } from "@/lib/finance/money";

/** List amounts: decimal-aligned tabular figures, cents in ink-soft, U+2212 for minus, + only when asked. */
export function Amount({ cents, sign }: { cents: number | null; sign?: "always" }) {
  if (cents === null) return <span className="text-ink-soft">—</span>;
  const { whole, cents: fraction, negative } = splitCents(cents);
  return (
    <span className="whitespace-nowrap tabular-nums">
      {negative ? "\u2212" : sign === "always" && cents > 0 ? "+" : ""}
      {whole}
      <span className="text-ink-soft">{fraction}</span>
    </span>
  );
}
