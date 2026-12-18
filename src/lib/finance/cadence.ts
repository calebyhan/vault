import { addDateKeyDays, dateKeyDayDiff } from "@/lib/time-zone";
import type { FinStream, Frequency } from "./types";

// How often a recurring stream charges, shared by committed bills, the radar and alerts.

const PERIOD_DAYS: Record<Frequency, number | null> = {
  WEEKLY: 7,
  BIWEEKLY: 14,
  SEMI_MONTHLY: 365.25 / 24,
  MONTHLY: 365.25 / 12,
  ANNUALLY: 365.25,
  UNKNOWN: null,
};

const PER_YEAR: Record<Frequency, number | null> = {
  WEEKLY: 52,
  BIWEEKLY: 26,
  SEMI_MONTHLY: 24,
  MONTHLY: 12,
  ANNUALLY: 1,
  UNKNOWN: null,
};

export const periodDays = (frequency: Frequency) => PERIOD_DAYS[frequency];
export const periodsPerYear = (frequency: Frequency) => PER_YEAR[frequency];

/** Calendar months later, clamped to the last day of a shorter month (Jan 31 → Feb 28). */
export function addMonthsKey(dateKey: string, months: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** The charge after `dateKey`, or null when Plaid doesn't know the frequency. */
export function nextOccurrence(dateKey: string, frequency: Frequency): string | null {
  switch (frequency) {
    case "WEEKLY":
      return addDateKeyDays(dateKey, 7);
    case "BIWEEKLY":
      return addDateKeyDays(dateKey, 14);
    case "SEMI_MONTHLY": {
      // The 1st and the 16th: Plaid's semi-monthly streams land twice a month.
      const day = Number(dateKey.slice(8));
      return day < 16 ? addDateKeyDays(dateKey, 15) : addMonthsKey(`${dateKey.slice(0, 8)}01`, 1);
    }
    case "MONTHLY":
      return addMonthsKey(dateKey, 1);
    case "ANNUALLY":
      return addMonthsKey(dateKey, 12);
    default:
      return null;
  }
}

/** A bill or subscription: an active outflow that isn't a card payment or a transfer (those are in "owed on cards"). */
export function isBillStream(stream: FinStream): boolean {
  const pfc = stream.pfcPrimary ?? "";
  return stream.direction === "outflow" && stream.isActive && !pfc.startsWith("TRANSFER_") && pfc !== "LOAN_PAYMENTS";
}

/** No charge in more than 1.5 cycles: probably cancelled (the radar's "quiet" flag). */
export function isQuiet(stream: FinStream, today: string): boolean {
  const period = periodDays(stream.frequency);
  if (!stream.lastDate || period === null) return false;
  return dateKeyDayDiff(stream.lastDate, today) > 1.5 * period;
}
