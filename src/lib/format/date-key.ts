const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Jan 2" from a YYYY-MM-DD date key, with no time-zone shifting. */
export function shortDate(dateKey: string): string {
  const [, m, d] = dateKey.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

/** "Mon, Dec 21" from a YYYY-MM-DD date key. */
export function weekdayDate(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()]}, ${MONTHS[m - 1]} ${d}`;
}
