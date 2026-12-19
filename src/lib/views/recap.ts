import { formatCents } from "@/lib/finance/money";
import type { RecapFacts } from "@/lib/finance/recap-facts";
import { weekdayDate } from "@/lib/format/date-key";
import { addDateKeyDays, isoDayFromDateKey, zonedDateKey } from "@/lib/time-zone";

// Home's weekly recap card (plan: Weekly recap → Card): the latest recap, where its text came
// from, the facts as a table ("See the numbers"), and earlier weeks to read back.

export const REGENERATIONS_PER_WEEK = 3;
const EARLIER = 4;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type RecapRow = {
  week_start: string;
  status: "ready" | "incomplete";
  body: string;
  source: "llm" | "template";
  model: string | null;
  facts: RecapFacts | { reasons: string[] };
  regenerations: number;
};

export type NumbersRow = { label: string; value: string; note?: string };
export type NumbersSection = { title: string; rows: NumbersRow[] };

export type RecapCard = {
  weekStart: string;
  heading: string;
  status: "ready" | "incomplete";
  body: string;
  footer: string | null;
  numbers: NumbersSection[];
  regenerationsLeft: number;
  earlier: { weekStart: string; heading: string; body: string; footer: string | null }[];
};

/** "Dec 14–20", "Nov 30–Dec 6". */
export function recapWeekLabel(weekStart: string): string {
  const end = addDateKeyDays(weekStart, 6);
  const [, m1, d1] = weekStart.split("-").map(Number);
  const [, m2, d2] = end.split("-").map(Number);
  return m1 === m2 ? `${MONTHS[m1 - 1]} ${d1}–${d2}` : `${MONTHS[m1 - 1]} ${d1}–${MONTHS[m2 - 1]} ${d2}`;
}

const money = (cents: number) => formatCents(cents, { dollars: true });
const signed = (cents: number) => (cents > 0 ? `+${money(cents)}` : money(cents));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function footer(row: RecapRow): string | null {
  if (row.status !== "ready") return null;
  return row.source === "llm" && row.model ? `Written by ${row.model.replace(/^openai\//, "")}` : "Template · AI unavailable";
}

function numbers(f: RecapFacts): NumbersSection[] {
  const spending: NumbersRow[] = [
    { label: "Spent", value: money(f.spentCents) },
    { label: "Bills and subscriptions", value: money(f.recurringCents) },
    f.vsBaseline
      ? { label: "Everyday", value: money(f.everydayCents), note: `${f.vsBaseline.pct > 0 ? "+" : ""}${f.vsBaseline.pct}% vs usual` }
      : { label: "Everyday", value: money(f.everydayCents) },
  ];
  if (f.baselineCents !== null) spending.push({ label: "Usual everyday week", value: money(f.baselineCents), note: plural(f.baselineWeeks, "week") });

  const sections: NumbersSection[] = [
    { title: "Spending", rows: spending },
    {
      title: "By category",
      rows: f.byCategory.map((c) => ({ label: c.label, value: money(c.cents), ...(c.baselineCents !== null && { note: `usually ${money(c.baselineCents)}` }) })),
    },
    {
      title: "Top merchants",
      rows: f.topMerchants.map((m) => ({
        label: m.merchant,
        value: money(m.cents),
        note: m.usualCount ? `${plural(m.count, "charge")}, usually ${m.usualCount} a week` : plural(m.count, "charge"),
      })),
    },
    { title: "Came in", rows: f.income.sources.map((s) => ({ label: s.source, value: money(s.cents), note: weekdayDate(s.date) })) },
    {
      title: "Net worth change",
      rows: f.netWorthChange
        ? [
            { label: "Cash and cards", value: signed(f.netWorthChange.cashCreditCents) },
            { label: "Investments", value: signed(f.netWorthChange.investmentsCents) },
          ]
        : [],
    },
    {
      title: "Coming up",
      rows: [
        ...f.comingUp.bills.map((b) => ({ label: b.name, value: money(b.cents), note: weekdayDate(b.date) })),
        ...f.comingUp.cardDues.map((d) => ({ label: `${d.card} payment`, value: "", note: weekdayDate(d.date) })),
      ],
    },
  ];
  return sections.filter((s) => s.rows.length > 0);
}

export function buildRecapCard(rows: RecapRow[], now: Date, timeZone: string): RecapCard | null {
  const sorted = [...rows].sort((a, b) => b.week_start.localeCompare(a.week_start));
  const [latest, ...older] = sorted;
  if (!latest) return null;

  const today = zonedDateKey(now, timeZone);
  const lastWeek = addDateKeyDays(today, -isoDayFromDateKey(today) - 7);
  const heading = (weekStart: string) => (weekStart === lastWeek ? `Last week, ${recapWeekLabel(weekStart)}` : `Week of ${recapWeekLabel(weekStart)}`);
  const ready = latest.status === "ready" && "spentCents" in latest.facts;

  return {
    weekStart: latest.week_start,
    heading: heading(latest.week_start),
    status: latest.status,
    body: latest.body,
    footer: footer(latest),
    numbers: ready ? numbers(latest.facts as RecapFacts) : [],
    regenerationsLeft: ready ? Math.max(0, REGENERATIONS_PER_WEEK - latest.regenerations) : 0,
    earlier: older
      .filter((r) => r.status === "ready")
      .slice(0, EARLIER)
      .map((r) => ({ weekStart: r.week_start, heading: heading(r.week_start), body: r.body, footer: footer(r) })),
  };
}
