import { shortDate } from "@/lib/format/date-key";
import { shortInstitution } from "@/lib/format/institution";
import { addDateKeyDays, dateKeyDayDiff, isoDayFromDateKey, zonedDateKey, zonedDateTimeToUtc } from "@/lib/time-zone";

// When the weekly recap is due and whether the data is ready for it (plan: Weekly recap → When it
// runs, Eligibility). No Monday cron job: every 15-minute tick asks recapDue, so a missed tick or
// stale data simply retries at the next one.

const DUE_HOUR = 8;
const FRESH_MS = 24 * 60 * 60 * 1000;
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** The recap due now: last week's, from 08:00 Monday local. `cutoff` is Wednesday 08:00, when it's written regardless. */
export function recapDue(now: Date, timeZone: string): { weekStart: string; cutoff: Date } | null {
  const today = zonedDateKey(now, timeZone);
  const thisMonday = addDateKeyDays(today, -isoDayFromDateKey(today));
  if (now < zonedDateTimeToUtc(thisMonday, timeZone, DUE_HOUR)) return null;
  return { weekStart: addDateKeyDays(thisMonday, -7), cutoff: zonedDateTimeToUtc(addDateKeyDays(thisMonday, 2), timeZone, DUE_HOUR) };
}

export type EligibilityItem = {
  institution: string;
  status: "ok" | "needs_repair" | "revoked";
  products: string[];
  historicalUpdateComplete: boolean;
  lastSyncedAt: string | null;
};

export type Eligibility =
  | { status: "ready"; notes: string[] }
  /** Write an `incomplete` row with these reasons and retry next tick. */
  | { status: "wait"; reasons: string[] }
  /** Past the cutoff: write the recap anyway, saying what may be missing. */
  | { status: "late"; notes: string[] };

/** What's wrong with one Item, as a clause ("Amex hasn't synced since Thursday"), or null. */
function problem(item: EligibilityItem, now: Date, timeZone: string): string | null {
  const name = shortInstitution(item.institution);
  if (item.status === "needs_repair") return `${name} needs to be reconnected`;
  if (!item.lastSyncedAt) return `${name} hasn't synced yet`;
  if (now.getTime() - Date.parse(item.lastSyncedAt) > FRESH_MS) {
    const synced = zonedDateKey(item.lastSyncedAt, timeZone);
    const ago = dateKeyDayDiff(synced, zonedDateKey(now, timeZone));
    return `${name} hasn't synced since ${ago < 7 ? DAYS[isoDayFromDateKey(synced)] : shortDate(synced)}`;
  }
  if (!item.historicalUpdateComplete) return `${name} is still loading its history`;
  return null;
}

/** Every Item with transactions must be ok, synced in the last 24 hours and fully backfilled. */
export function recapEligibility(items: EligibilityItem[], now: Date, cutoff: Date, timeZone: string): Eligibility {
  const problems = items
    .filter((i) => i.status !== "revoked" && i.products.includes("transactions"))
    .map((i) => problem(i, now, timeZone))
    .filter((p): p is string => p !== null);
  if (problems.length === 0) return { status: "ready", notes: [] };
  if (now < cutoff) return { status: "wait", reasons: problems.map((p) => `${p}.`) };
  return { status: "late", notes: problems.map((p) => `${p}, so this recap may be missing its charges.`) };
}
