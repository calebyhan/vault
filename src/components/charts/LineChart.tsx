"use client";

import { formatCents } from "@/lib/finance/money";
import { axisMoney, linePath, plotY, type LineChartData } from "@/lib/format/chart";
import { ChartTable, Gridlines, Legend, LegendItem, PlotSlider } from "./ChartParts";
import { useScrub } from "./useScrub";

const money = (cents: number | null) => (cents === null ? "" : formatCents(cents, { dollars: true, whole: true }));

/** One line over time, with an optional dashed "usual" line. The picked day is read out in words above it. */
export function LineChart({ label, valueName, data }: { label: string; valueName: string; data: LineChartData }) {
  const { points, low, high } = data;
  const nearest = (position: number) =>
    points.reduce((best, p, i) => (Math.abs(p.x - position) < Math.abs(points[best].x - position) ? i : best), 0);
  const { index, setPicked, plot } = useScrub(data.restIndex, nearest);
  const point = points[index];

  return (
    <div>
      <p className="text-body">{point.readout}</p>
      <div className="mt-4 pl-12">
        <div {...plot} className="chart-plot relative h-44 wide:h-64">
          <Gridlines ticks={data.ticks.map((t) => ({ label: axisMoney(t, high), top: plotY(t, low, high) }))} />
          <span aria-hidden="true" className="absolute bottom-0 top-0 w-px bg-button-edge" style={{ left: `${point.x * 100}%` }} />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible" fill="none" strokeLinecap="round" strokeLinejoin="round">
            {data.hasUsual && (
              <path
                d={linePath(points.map((p) => ({ x: p.x, cents: p.usualCents })), low, high)}
                className="stroke-ink-soft"
                strokeWidth={1.5}
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
              />
            )}
            <path d={linePath(points, low, high)} className="stroke-intaglio" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </svg>
          {point.cents !== null && (
            <span
              aria-hidden="true"
              className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-intaglio ring-2 ring-ground"
              style={{ left: `${point.x * 100}%`, top: `${plotY(point.cents, low, high)}%` }}
            />
          )}
          <PlotSlider label={label} count={points.length} index={index} readout={point.readout} onPick={setPicked} />
        </div>
        <div aria-hidden="true" className="mt-2 flex justify-between text-caption text-ink-soft">
          <span>{points[0].label}</span>
          <span>{points.at(-1)!.label}</span>
        </div>
      </div>
      {data.hasUsual && (
        <Legend>
          <LegendItem mark={<span className="w-4 border-t-2 border-intaglio" />}>{valueName}</LegendItem>
          <LegendItem mark={<span className="w-4 border-t-2 border-dashed border-ink-soft" />}>Usual</LegendItem>
        </Legend>
      )}
      <ChartTable
        caption={label}
        head={["Day", valueName, ...(data.hasUsual ? ["Usual"] : [])]}
        rows={points.map((p) => ({ key: `${p.label}-${p.x}`, cells: [p.label, money(p.cents), ...(data.hasUsual ? [money(p.usualCents)] : [])] }))}
      />
    </div>
  );
}
