// Month keys ("2026-12"): the calendar months the Spending tab works in. Pure string math on the
// user's own calendar; no time zones here.

const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const parts = (month: string) => month.split("-").map(Number) as [number, number];

/** The month a YYYY-MM-DD date key falls in. */
export const monthOf = (dateKey: string) => dateKey.slice(0, 7);

export function addMonths(month: string, count: number): string {
  const [y, m] = parts(month);
  return new Date(Date.UTC(y, m - 1 + count, 1)).toISOString().slice(0, 7);
}

export function daysInMonth(month: string): number {
  const [y, m] = parts(month);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export const monthEnd = (month: string) => `${month}-${daysInMonth(month)}`;

/** "December 2026" */
export function monthTitle(month: string): string {
  const [y, m] = parts(month);
  return `${NAMES[m - 1]} ${y}`;
}

/** "December" */
export const monthName = (month: string) => NAMES[parts(month)[1] - 1];

/** "Dec" */
export const shortMonth = (month: string) => monthName(month).slice(0, 3);

/** A month from the URL; anything malformed is null. */
export function parseMonth(value: string | string[] | undefined): string | null {
  return typeof value === "string" && MONTH_RE.test(value) ? value : null;
}
