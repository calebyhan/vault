// Pure pieces of push delivery, kept apart from send.ts so they test without web-push or Supabase.

/** Vault's alert types (Push alerts table, plus the weekly recap). */
export const ALERT_TYPES = [
  "statement_due",
  "high_utilization",
  "price_increase",
  "large_charge",
  "possible_duplicate",
  "refund_overdue",
  "connection_broken",
  "consent_expiring",
  "snapshot_missed",
  "weekly_recap",
] as const;

export type AlertType = (typeof ALERT_TYPES)[number];

/** "test" is the Settings → Send test push button; it only needs push to be on. */
export type PushKind = AlertType | "test";

export type NotificationPreferences = { enabled: boolean } & Record<`${AlertType}_enabled`, boolean>;

export interface VaultPush {
  kind: PushKind;
  dedupeKey: string;
  title: string;
  body: string;
  url: string;
}

export function shouldDeliver(prefs: NotificationPreferences | null, kind: PushKind): boolean {
  if (!prefs?.enabled) return false;
  if (kind === "test") return true;
  return prefs[`${kind}_enabled`] === true;
}

export function buildPushPayload(push: VaultPush, now: Date): string {
  return JSON.stringify({
    title: push.title,
    body: push.body,
    url: push.url,
    tag: `${push.kind}:${push.dedupeKey}`,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    timestamp: now.getTime(),
  });
}
