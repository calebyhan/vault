// Money is integer cents inside lib/finance and lib/ai (plan: Architecture). PostgREST hands
// `numeric` to JavaScript as a float, so rows are converted here, at the query boundary, by
// reading the decimal digits rather than multiplying a float by 100. Formatting happens only
// in the UI.

const MINUS = "\u2212";
const grouping = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Exact cents from a numeric value; half-cents round away from zero. */
export function toCents(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  let text: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`Not an amount: ${value}`);
    // String() gives the shortest decimal that round-trips, e.g. 12.99 → "12.99".
    text = String(value);
  } else {
    text = value.trim();
  }
  if (/e/i.test(text)) {
    const n = Number(text);
    if (!Number.isFinite(n)) throw new Error(`Not an amount: ${value}`);
    text = n.toFixed(10);
  }
  const match = /^([+-])?(\d+)(?:\.(\d*))?$/.exec(text);
  if (!match) throw new Error(`Not an amount: ${value}`);

  const negative = match[1] === "-";
  const fraction = `${match[3] ?? ""}000`;
  let cents = Number(match[2]) * 100 + Number(fraction.slice(0, 2));
  if (Number(fraction[2]) >= 5) cents += 1;
  return negative && cents !== 0 ? -cents : cents;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function splitCents(cents: number): { whole: string; cents: string; negative: boolean } {
  const abs = Math.abs(cents);
  return { whole: grouping.format(Math.floor(abs / 100)), cents: `.${pad2(abs % 100)}`, negative: cents < 0 };
}

/**
 * "1,904.12", "−86.40" (lists); "$1,284" with { dollars, whole } (the hero);
 * "+300.00" with { sign: "always" } for inflows. Color never carries the sign.
 */
export function formatCents(
  cents: number,
  opts: { dollars?: boolean; whole?: boolean; sign?: "auto" | "always" } = {}
): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const sign = negative ? MINUS : opts.sign === "always" && cents > 0 ? "+" : "";
  const currency = opts.dollars ? "$" : "";
  if (opts.whole) return `${sign}${currency}${grouping.format(Math.round(abs / 100))}`;
  return `${sign}${currency}${grouping.format(Math.floor(abs / 100))}.${pad2(abs % 100)}`;
}
