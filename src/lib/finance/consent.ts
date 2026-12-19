import { dateKeyDayDiff, safeTimeZone, zonedDateKey } from "@/lib/time-zone";
import type { AlertCandidate } from "./alerts";
import { dayPhrase } from "./alerts";

// Bank access that ends on a date (plan: M5, show when a bank's access is about to expire).
// Some institutions give an Item a consent expiry; Plaid reports it on the Item, and every sync
// stores it in plaid_items.consent_expires_at. Renewing is update mode, which uses no slot.

/** The banner shows from two weeks out; one push goes out a week before. */
const BANNER_DAYS = 14;
const PUSH_DAYS = 7;

export type ConsentItem = {
  id: string;
  institution: string;
  status: "ok" | "needs_repair" | "revoked";
  consentExpiresAt: string | null;
};

/** Days from today to the expiry, in my calendar; null without a readable date. */
function daysLeft(item: ConsentItem, now: Date, timeZone: string): { days: number; expiry: string; today: string } | null {
  if (!item.consentExpiresAt || Number.isNaN(Date.parse(item.consentExpiresAt))) return null;
  const tz = safeTimeZone(timeZone, "America/New_York");
  const today = zonedDateKey(now, tz);
  const expiry = zonedDateKey(new Date(item.consentExpiresAt), tz);
  return { days: dateKeyDayDiff(today, expiry), expiry, today };
}

/** The banner for a working connection whose access ends within two weeks (or already has). */
export function consentNotice(item: ConsentItem, now: Date, timeZone: string): { text: string; daysLeft: number } | null {
  // A broken connection already has "needs reconnecting"; one warning per connection.
  if (item.status !== "ok") return null;
  const left = daysLeft(item, now, timeZone);
  if (!left || left.days > BANNER_DAYS) return null;
  const when = left.days < 0 ? `ended ${dayPhrase(left.expiry, left.today)}` : `ends ${dayPhrase(left.expiry, left.today)}`;
  return { text: `${item.institution} access ${when}. Renew it to keep syncing.`, daysLeft: left.days };
}

/** One push a week out, keyed by item and expiry date: a renewal with a new date can warn again. */
export function consentAlerts(items: ConsentItem[], now: Date, timeZone: string): AlertCandidate[] {
  return items.flatMap((item) => {
    if (item.status !== "ok") return [];
    const left = daysLeft(item, now, timeZone);
    if (!left || left.days < 0 || left.days > PUSH_DAYS) return [];
    return [
      {
        type: "consent_expiring" as const,
        dedupeKey: `${item.id}:${left.expiry}`,
        title: `${item.institution} access ends ${dayPhrase(left.expiry, left.today)}`,
        body: "Renew it in Accounts to keep syncing. Renewing doesn’t use a connection slot.",
        url: "/accounts",
        payload: { itemId: item.id, expiresAt: item.consentExpiresAt },
      },
    ];
  });
}
