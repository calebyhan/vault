import type { ReactNode } from "react";

/** Keyboard and screen reader access to a chart: an invisible slider over the plot that reads each point out. */
export function PlotSlider({ label, count, index, readout, onPick }: { label: string; count: number; index: number; readout: string; onPick: (index: number) => void }) {
  return (
    <input
      type="range"
      aria-label={label}
      aria-valuetext={readout}
      min={0}
      max={count - 1}
      step={1}
      value={index}
      onChange={(e) => onPick(Number(e.target.value))}
      // The pointer is handled on the plot, which maps to points exactly; a slider thumb is inset.
      className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
    />
  );
}

/** Hairlines at each tick with their labels in the left gutter. `ticks` are positioned by the caller. */
export function Gridlines({ ticks }: { ticks: { label: string; top: number }[] }) {
  return ticks.map((t) => (
    <span key={t.label} aria-hidden="true" className="absolute left-0 right-0 border-t border-rule" style={{ top: `${t.top}%` }}>
      <span className="absolute -left-12 w-10 -translate-y-1/2 text-right text-caption tabular-nums text-ink-soft">{t.label}</span>
    </span>
  ));
}

/** The chart's numbers as a table, for reading them all. */
export function ChartTable({ caption, head, rows }: { caption: string; head: string[]; rows: { key: string; cells: string[] }[] }) {
  return (
    <details className="mt-2">
      <summary className="min-h-11 w-fit cursor-pointer py-2.5 text-secondary font-medium text-intaglio">Show as a table</summary>
      <table className="w-full max-w-md text-secondary tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-rule text-ink-soft">
            {head.map((h, i) => (
              <th key={h} scope="col" className={`py-1.5 font-medium ${i === 0 ? "text-left" : "pl-4 text-right"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-rule-soft last:border-b-0">
              {row.cells.map((cell, i) =>
                i === 0 ? (
                  <th key={head[i]} scope="row" className="py-1.5 text-left font-normal">
                    {cell}
                  </th>
                ) : (
                  <td key={head[i]} className="py-1.5 pl-4 text-right">
                    {cell}
                  </td>
                )
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export function Legend({ children }: { children: ReactNode }) {
  return <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-secondary text-ink-soft">{children}</ul>;
}

export function LegendItem({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <li className="inline-flex items-center gap-2">
      <span aria-hidden="true" className="inline-flex w-4 justify-center">
        {mark}
      </span>
      {children}
    </li>
  );
}
