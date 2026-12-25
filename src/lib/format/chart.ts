import { formatCents } from "@/lib/finance/money";

// Geometry and axis labels for the hand-drawn charts. Pure, so the arithmetic is tested and the
// components only place marks.

const STEPS = [1, 2, 2.5, 5, 10];
const TARGET_INTERVALS = 3;
/** One dollar: an axis never needs finer ticks. */
const MIN_STEP = 100;

/** Clean, evenly spaced values (cents) from at or below `low` to at or above `high`. */
export function niceTicks(low: number, high: number): number[] {
  if (low === high) {
    if (low === 0) return [0, MIN_STEP];
    low -= MIN_STEP;
    high += MIN_STEP;
  }
  const raw = Math.max((high - low) / TARGET_INTERVALS, MIN_STEP);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = STEPS.map((s) => s * magnitude).find((s) => s >= raw)!;
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

/** An axis label: "$1,500", or "$12.5K" on an axis that reaches $10,000. */
export function axisMoney(cents: number, axisMax: number): string {
  if (axisMax < 1_000_000) return formatCents(cents, { dollars: true, whole: true });
  const thousands = Math.round(Math.abs(cents) / 10_000) / 10;
  return cents === 0 ? "$0" : `${cents < 0 ? "\u2212" : ""}$${thousands}K`;
}

export type PlotPoint = { x: number; cents: number | null };

/** 0 at the top of the box, 100 at the bottom. */
export const plotY = (cents: number, low: number, high: number) => 100 - ((cents - low) / (high - low)) * 100;

/** An SVG path in a 100 × 100 box; x runs 0 to 1. Points without a value are left out. */
export function linePath(points: PlotPoint[], low: number, high: number): string {
  const round = (n: number) => Math.round(n * 100) / 100;
  return points
    .filter((p): p is { x: number; cents: number } => p.cents !== null)
    .map((p, i) => `${i === 0 ? "M" : "L"}${round(p.x * 100)},${round(plotY(p.cents, low, high))}`)
    .join(" ");
}

export type LinePoint = {
  /** 0 to 1 across the plot. */
  x: number;
  label: string;
  cents: number | null;
  /** The comparison line, when there is one. */
  usualCents: number | null;
  /** What the chart says when this point is picked. */
  readout: string;
};

/** Everything a line chart draws, worked out on the server. */
export type LineChartData = {
  points: LinePoint[];
  ticks: number[];
  low: number;
  high: number;
  /** The point read out until another is picked. */
  restIndex: number;
  hasUsual: boolean;
};

/** `fromZero`: running totals start at nothing; balances don't have to. */
export function lineChart(points: LinePoint[], restIndex: number, fromZero: boolean): LineChartData {
  const values = points.flatMap((p) => [p.cents, p.usualCents]).filter((v): v is number => v !== null);
  const ticks = niceTicks(Math.min(...values, ...(fromZero ? [0] : [])), Math.max(...values, ...(fromZero ? [0] : [])));
  return { points, ticks, low: ticks[0], high: ticks.at(-1)!, restIndex, hasUsual: points.some((p) => p.usualCents !== null) };
}
