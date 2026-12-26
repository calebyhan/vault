import type { SupabaseClient } from "@supabase/supabase-js";
import { findAlerts } from "@/lib/finance/alerts";
import { consentAlerts } from "@/lib/finance/consent";
import { refundAlerts } from "@/lib/finance/refunds";
import { snapshotMissedAlert } from "@/lib/finance/snapshots";
import type { AlertType, VaultPush } from "@/lib/notifications/push";
import { alertHref } from "@/lib/notifications/alert-links";
import { isWithinQuietHours } from "@/lib/notifications/quiet-hours";
import type { SendResult } from "@/lib/notifications/send";
import { loadFinance } from "@/lib/queries/finance";
import { loadRefunds, settleRefundAlerts } from "@/lib/queries/refunds";
import { addDateKeyDays, safeTimeZone, zonedDateKey } from "@/lib/time-zone";

// The 15-minute `notifications` tick (plan: Push alerts). For each user with a live connection:
//   1. record every alert lib/finance finds (the unique dedupe key makes each fire once);
//   2. deliver what's undelivered: outside quiet hours, younger than a day, not dismissed.
// Until Gate B sign-off, `pushAlerts` is off: alerts land in the Home inbox but only the
// connection alert (live since M1, exempt from quiet hours) is pushed.

const HOLD_LIMIT_MS = 24 * 3_600_000;

export type NotificationDeps = {
  db: SupabaseClient;
  now: () => Date;
  send: (userId: string, push: VaultPush) => Promise<SendResult>;
  pushAlerts: boolean;
  /** Weekly recap pushes: off until 4 generated recaps have been read (plan: Gates). */
  pushRecaps: boolean;
};

export type NotificationResult = { users: number; created: number; pushed: number };

function must<T>(what: string, result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(`notifications: ${what} failed: ${result.error.message}`);
  return result.data as T;
}

export async function runNotifications({ db, now: clock, send, pushAlerts, pushRecaps }: NotificationDeps): Promise<NotificationResult> {
  const now = clock();
  const owners = must("loading users", await db.from("plaid_items").select("user_id").neq("status", "revoked")) as { user_id: string }[];
  const users = [...new Set(owners.map((o) => o.user_id))];
  let created = 0;
  let pushed = 0;

  // One user at a time on purpose: it's a single-user app, and it keeps the database load flat.
  for (const userId of users) {
    const data = await loadFinance(db, userId, now);
    const today = zonedDateKey(now, safeTimeZone(data.settings.timeZone, "America/New_York"));

    // Before anything is delivered: a refund that has arrived clears its nudge instead of pushing it.
    const refunds = await loadRefunds(db, userId, data.accounts, today);
    await settleRefundAlerts(db, userId, refunds, today, now);

    // The newest snapshot dated yesterday or earlier: if it's older than yesterday, the job stopped.
    const latestSnapshot = must(
      "loading the latest snapshot",
      await db
        .from("balance_snapshots")
        .select("snapshot_date")
        .eq("user_id", userId)
        .lte("snapshot_date", addDateKeyDays(today, -1))
        .order("snapshot_date", { ascending: false })
        .limit(1)
    ) as { snapshot_date: string }[];
    const missed = snapshotMissedAlert(latestSnapshot[0]?.snapshot_date ?? null, now, data.settings.timeZone);

    const found = [...findAlerts(data, now), ...refundAlerts(refunds.tracked, refunds.statuses, today), ...consentAlerts(data.items, now, data.settings.timeZone), ...(missed ? [missed] : [])];
    if (found.length > 0) {
      // One batch; the unique (user_id, type, dedupe_key) skips alerts that already exist.
      const inserted = must(
        "recording alerts",
        await db
          .from("alerts")
          .upsert(
            found.map((alert) => ({
              user_id: userId,
              type: alert.type,
              dedupe_key: alert.dedupeKey,
              payload: { ...alert.payload, title: alert.title, body: alert.body, url: alert.url },
              created_at: now.toISOString(),
            })),
            { onConflict: "user_id,type,dedupe_key", ignoreDuplicates: true }
          )
          .select("id")
      ) as { id: string }[];
      created += inserted.length;
    }

    const quiet = isWithinQuietHours(now, data.quietHours);
    const waiting = must(
      "loading undelivered alerts",
      await db
        .from("alerts")
        .select("id, type, dedupe_key, payload")
        .eq("user_id", userId)
        .is("pushed_at", null)
        .is("dismissed_at", null)
        .gte("created_at", new Date(now.getTime() - HOLD_LIMIT_MS).toISOString())
        .order("created_at")
    ) as { id: string; type: AlertType; dedupe_key: string; payload: Record<string, unknown> }[];

    const deliverable = waiting.filter((alert) => {
      if (alert.type === "connection_broken") return true;
      return !quiet && (alert.type === "weekly_recap" ? pushRecaps : pushAlerts);
    });
    const results = await Promise.all(
      deliverable.map(async (alert) => {
        const result = await send(userId, {
          kind: alert.type,
          dedupeKey: alert.dedupe_key,
          title: String(alert.payload.title ?? "Vault"),
          body: String(alert.payload.body ?? ""),
          // Worked out again rather than read from the payload, so alerts stored before M5 link somewhere too.
          url: alertHref(alert.type, alert.payload),
        });
        if (result.sent === 0) return false;
        must("marking pushed", await db.from("alerts").update({ pushed_at: now.toISOString() }).eq("id", alert.id).select("id"));
        return true;
      })
    );
    pushed += results.filter(Boolean).length;
  }

  return { users: users.length, created, pushed };
}
