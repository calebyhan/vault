import { toCents } from "@/lib/finance/money";
import { normalizeTimeZone } from "@/lib/time-zone";

// Settings → the `settings` row (plan: Settings). Pure, so every bound and message is tested.
// Money goes to Postgres as an exact decimal string (from cents), never a float.

export type SettingsFields = {
  buffer: string;
  billsHorizonDays: string;
  nextIncomeDate: string;
  largeCharge: string;
  medianMultiple: string;
  utilizationPct: string;
  quietStart: string;
  quietEnd: string;
  timeZone: string;
};

export type SettingsRow = {
  safe_to_spend_buffer: string;
  bills_horizon_days: number;
  next_income_date: string | null;
  large_charge_amount: string;
  large_charge_median_multiple: number;
  utilization_alert_pct: number;
  quiet_hours_start: string;
  quiet_hours_end: string;
  time_zone: string;
};

export type SettingsParse = { ok: true; row: SettingsRow } | { ok: false; errors: Partial<Record<keyof SettingsFields, string>> };

function dollars(raw: string, min: number): string | null {
  let cents: number | null;
  try {
    cents = toCents(raw.replace(/[$,\s]/g, ""));
  } catch {
    return null;
  }
  if (cents === null || cents < min * 100) return null;
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

function number(raw: string, min: number, max: number): number | null {
  const n = Number(raw.trim());
  return raw.trim() !== "" && Number.isFinite(n) && n >= min && n <= max ? n : null;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseSettingsForm(f: SettingsFields): SettingsParse {
  const errors: Partial<Record<keyof SettingsFields, string>> = {};

  const buffer = dollars(f.buffer, 0);
  if (buffer === null) errors.buffer = "Enter an amount of $0 or more.";
  const horizon = number(f.billsHorizonDays, 7, 60);
  if (horizon === null || !Number.isInteger(horizon)) errors.billsHorizonDays = "Enter a number of days from 7 to 60.";
  const nextIncome = f.nextIncomeDate.trim();
  if (nextIncome !== "" && (!DATE.test(nextIncome) || Number.isNaN(Date.parse(nextIncome)))) errors.nextIncomeDate = "Enter a date, or leave it empty.";
  const large = dollars(f.largeCharge, 1);
  if (large === null) errors.largeCharge = "Enter an amount of $1 or more.";
  const multiple = number(f.medianMultiple, 1.5, 10);
  if (multiple === null) errors.medianMultiple = "Enter a multiple from 1.5 to 10.";
  const utilization = number(f.utilizationPct, 5, 90);
  if (utilization === null) errors.utilizationPct = "Enter a percentage from 5 to 90.";
  if (!TIME.test(f.quietStart.trim())) errors.quietStart = "Enter a time like 22:00.";
  if (!TIME.test(f.quietEnd.trim())) errors.quietEnd = "Enter a time like 08:00.";
  const timeZone = normalizeTimeZone(f.timeZone.trim());
  if (!timeZone) errors.timeZone = "Choose a time zone from the list.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    row: {
      safe_to_spend_buffer: buffer!,
      bills_horizon_days: horizon!,
      next_income_date: nextIncome === "" ? null : nextIncome,
      large_charge_amount: large!,
      large_charge_median_multiple: multiple!,
      utilization_alert_pct: utilization!,
      quiet_hours_start: f.quietStart.trim(),
      quiet_hours_end: f.quietEnd.trim(),
      time_zone: timeZone!,
    },
  };
}
