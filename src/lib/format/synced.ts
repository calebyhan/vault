import { formatZonedDate, zonedDateKey, dateKeyDayDiff } from "@/lib/time-zone";

/** "Synced 12 min ago" (status line, institution headers). */
export function syncedLabel(iso: string | null, nowMs: number, timeZone: string): string {
  if (!iso) return "Not synced yet";
  const diffMs = Math.max(0, nowMs - Date.parse(iso));
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "Synced just now";
  if (minutes < 60) return `Synced ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Synced ${hours} hr ago`;
  const days = dateKeyDayDiff(zonedDateKey(iso, timeZone), zonedDateKey(new Date(nowMs), timeZone));
  if (days === 1) return "Synced yesterday";
  return `Synced ${formatZonedDate(iso, timeZone, { month: "short", day: "numeric" })}`;
}
