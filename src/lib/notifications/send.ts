import "server-only";
import { sendNotification, setVapidDetails, type PushSubscription } from "web-push";
import { getWebPushPrivateKey, getWebPushPublicKey, getWebPushSubject } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/server";
import { isPushServiceEndpoint } from "./endpoint";
import { buildPushPayload, shouldDeliver, type NotificationPreferences, type VaultPush } from "./push";

// Ported from axis's send.ts. Axis records every send in notification_events; vault's
// equivalent is the alerts inbox, which arrives with that table (M1) and the alert
// runner (M3), along with quiet hours (see quiet-hours.ts). In M0 this only delivers.

type PushSubscriptionRow = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type SendResult = {
  sent: number;
  skipped: "not_configured" | "preference_error" | "subscription_error" | "disabled" | "no_subscriptions" | "send_failed" | null;
};

let webPushConfigured = false;

function configureWebPush(): boolean {
  const publicKey = getWebPushPublicKey();
  const privateKey = getWebPushPrivateKey();

  if (!publicKey || !privateKey) return false;
  if (!webPushConfigured) {
    setVapidDetails(getWebPushSubject(), publicKey, privateKey);
    webPushConfigured = true;
  }
  return true;
}

function toPushSubscription(row: PushSubscriptionRow): PushSubscription {
  return { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } };
}

export async function sendPushToUser(userId: string, push: VaultPush): Promise<SendResult> {
  if (!configureWebPush()) {
    console.warn("[notifications] Web Push is not configured; skipping send.");
    return { sent: 0, skipped: "not_configured" };
  }

  const supabase = createAdminClient();

  const [{ data: prefs, error: prefsError }, { data: subscriptions, error: subscriptionsError }] = await Promise.all([
    supabase.from("notification_preferences").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId),
  ]);

  if (prefsError) {
    console.error("[notifications] Preference lookup failed", { code: prefsError.code, message: prefsError.message });
    return { sent: 0, skipped: "preference_error" };
  }
  if (subscriptionsError) {
    console.error("[notifications] Subscription lookup failed", {
      code: subscriptionsError.code,
      message: subscriptionsError.message,
    });
    return { sent: 0, skipped: "subscription_error" };
  }

  if (!shouldDeliver(prefs as NotificationPreferences | null, push.kind)) {
    return { sent: 0, skipped: "disabled" };
  }

  const rows = (subscriptions ?? []) as PushSubscriptionRow[];
  if (rows.length === 0) return { sent: 0, skipped: "no_subscriptions" };

  const payload = buildPushPayload(push, new Date());
  let sent = 0;

  await Promise.all(
    rows.map(async (row) => {
      // Checked here too: a signed-in user can write this table without going through the route.
      if (!isPushServiceEndpoint(row.endpoint)) {
        console.error("[notifications] Not a push service; skipped", { subscriptionId: row.id });
        return;
      }
      try {
        await sendNotification(toPushSubscription(row), payload);
        sent += 1;
      } catch (err) {
        const { statusCode, body } = err as { statusCode?: number; body?: string };
        if (statusCode === 404 || statusCode === 410) {
          // The browser dropped this subscription; forget it.
          await supabase.from("push_subscriptions").delete().eq("id", row.id);
          return;
        }
        // Push endpoints are capability URLs, so log the row id, never the endpoint.
        console.error("[notifications] Push send failed", {
          subscriptionId: row.id,
          statusCode,
          // The push service's reason, e.g. Apple's {"reason":"BadJwtToken"}. Contains no keys.
          body: typeof body === "string" ? body.slice(0, 300) : undefined,
          kind: push.kind,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })
  );

  return { sent, skipped: sent > 0 ? null : "send_failed" };
}
