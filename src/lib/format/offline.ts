import { shortDate } from "./date-key";
import { zonedDateKey } from "@/lib/time-zone";

/** "Offline, as of 9:14 am" (plan: Empty, first-run and offline states), from when the page on screen was rendered. */
export function offlineTitle(renderedAt: string | null, now: Date, timeZone: string): string {
  const at = renderedAt ? new Date(renderedAt) : null;
  if (!at || Number.isNaN(at.getTime())) return "You’re offline";
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", hour12: true })
    .format(at)
    .replace(/\s?([AP])M$/i, (_, m: string) => ` ${m.toLowerCase()}m`);
  const day = zonedDateKey(at, timeZone);
  return day === zonedDateKey(now, timeZone) ? `Offline, as of ${time}` : `Offline, as of ${shortDate(day)}, ${time}`;
}
