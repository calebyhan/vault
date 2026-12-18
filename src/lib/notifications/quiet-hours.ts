import { safeTimeZone } from "@/lib/time-zone";

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

function minutesOfDay(time: string): number {
  const match = TIME_RE.exec(time);
  if (!match) throw new Error(`Invalid time of day: ${time}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

function localMinutesOfDay(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTimeZone(timeZone),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  const minute = Number(parts.find((p) => p.type === "minute")?.value);
  return hour * 60 + minute;
}

/**
 * True when `now` falls inside [start, end) in the given zone. A window whose start is
 * after its end crosses midnight (22:00–08:00). Equal start and end means no quiet hours.
 */
export function isWithinQuietHours(
  now: Date,
  window: { start: string; end: string; timeZone: string }
): boolean {
  const start = minutesOfDay(window.start);
  const end = minutesOfDay(window.end);
  if (start === end) return false;

  const current = localMinutesOfDay(now, window.timeZone);
  return start < end ? current >= start && current < end : current >= start || current < end;
}
