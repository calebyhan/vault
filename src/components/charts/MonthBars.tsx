"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { formatCents } from "@/lib/finance/money";
import { axisMoney, niceTicks, plotY } from "@/lib/format/chart";
import { monthName, shortMonth } from "@/lib/months";
import type { TrendMonth } from "@/lib/views/spending";
import { ChartTable, Gridlines, Legend, LegendItem, PlotSlider } from "./ChartParts";
import { useScrub } from "./useScrub";

const money = (cents: number) => formatCents(cents, { dollars: true, whole: true });

type Props = {
  label: string;
  months: TrendMonth[];
  /** Offered as a filter when given; "Everything" also marks each month's income. */
  groups?: { group: string; label: string }[];
  /** Whether a picked month links to its Spending page. */
  linkMonths?: boolean;
  /** The month read out until another is picked; the newest when it isn't in the chart. */
  month?: string;
};

/** Spending per month as bars, income as a line across each. */
export function MonthBars({ label, months, groups, linkMonths = false, month }: Props) {
  const selectId = useId();
  const [group, setGroup] = useState("");
  const found = months.findIndex((m) => m.month === month);
  const { index, setPicked, plot } = useScrub(found === -1 ? months.length - 1 : found, (position) =>
    Math.min(months.length - 1, Math.floor(position * months.length))
  );
  const picked = months[index];
  const showIncome = groups !== undefined && group === "";
  const spent = (m: TrendMonth) => (group === "" ? m.spentCents : (m.groups[group] ?? 0));

  // A month of mostly refunds can be below zero: it has no bar, and the readout says so.
  const ticks = niceTicks(0, Math.max(0, ...months.map((m) => Math.max(spent(m), showIncome ? m.incomeCents : 0))));
  const high = ticks.at(-1)!;
  const top = (cents: number) => plotY(Math.max(0, cents), 0, high);
  const readout = `${picked.title}: ${money(spent(picked))} spent${showIncome ? `, ${money(picked.incomeCents)} came in` : ""}${picked.note ? ` (${picked.note})` : ""}`;

  return (
    <div>
      {groups && (
        <div className="mb-4">
          <label htmlFor={selectId} className="sr-only">
            Category
          </label>
          <select
            id={selectId}
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            className="min-h-11 max-w-full rounded-[10px] border border-button-edge bg-raised px-3 text-secondary font-medium"
          >
            <option value="">Everything</option>
            {groups.map((g) => (
              <option key={g.group} value={g.group}>
                {g.label}
              </option>
            ))}
          </select>
        </div>
      )}
      <p className="text-body">{readout}</p>
      <div className="mt-4 pl-12">
        <div {...plot} className="chart-plot relative h-44 wide:h-64">
          <Gridlines ticks={ticks.map((t) => ({ label: axisMoney(t, high), top: top(t) }))} />
          <div aria-hidden="true" className="absolute inset-0 flex">
            {months.map((m, i) => (
              <span key={m.month} className={`relative flex-1 ${i === index ? "bg-ink/5" : ""}`}>
                <span className="absolute inset-x-[2px] bottom-0 mx-auto max-w-6 rounded-t-[4px] bg-intaglio" style={{ top: `${top(spent(m))}%` }} />
                {showIncome && m.incomeCents > 0 && (
                  // Ringed in the ground color so it reads where it crosses the bar.
                  <span className="absolute inset-x-0 mx-auto h-[2px] max-w-9 -translate-y-1/2 bg-ink ring-1 ring-ground" style={{ top: `${top(m.incomeCents)}%` }} />
                )}
              </span>
            ))}
          </div>
          <PlotSlider label={label} count={months.length} index={index} readout={readout} onPick={setPicked} />
        </div>
        <div aria-hidden="true" className="mt-2 flex text-caption text-ink-soft">
          {months.map((m, i) => (
            <span key={m.month} className={`flex-1 text-center ${i === index ? "font-semibold text-ink" : ""}`}>
              <span className={months.length > 6 ? "sm:hidden" : "hidden"}>{shortMonth(m.month)[0]}</span>
              <span className={months.length > 6 ? "hidden sm:inline" : ""}>{shortMonth(m.month)}</span>
            </span>
          ))}
        </div>
      </div>
      {showIncome && (
        <Legend>
          <LegendItem mark={<span className="size-3 rounded-[3px] bg-intaglio" />}>Spent</LegendItem>
          <LegendItem mark={<span className="h-[2px] w-4 bg-ink" />}>Income</LegendItem>
        </Legend>
      )}
      {linkMonths && picked.month !== month && (
        <Link href={`/spending?month=${picked.month}`} className="mt-2 inline-flex min-h-11 items-center text-body font-medium text-intaglio underline decoration-1 underline-offset-4">
          See {monthName(picked.month)}
        </Link>
      )}
      <ChartTable
        caption={label}
        head={["Month", "Spent", ...(showIncome ? ["Income"] : [])]}
        rows={months.map((m) => ({
          key: m.month,
          cells: [`${m.title}${m.note ? ` (${m.note})` : ""}`, money(spent(m)), ...(showIncome ? [money(m.incomeCents)] : [])],
        }))}
      />
    </div>
  );
}
