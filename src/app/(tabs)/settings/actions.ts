"use server";

import { sendPushToUser, type SendResult } from "@/lib/notifications/send";
import { getSession } from "@/lib/supabase/server";

const MESSAGES: Record<NonNullable<SendResult["skipped"]>, string> = {
  not_configured: "Push isn’t set up on the server yet (VAPID keys are missing).",
  preference_error: "Couldn’t read your notification settings. Try again.",
  subscription_error: "Couldn’t read your devices. Try again.",
  disabled: "Push is off. Turn it on first.",
  no_subscriptions: "No device is subscribed. Turn push on on this device first.",
  send_failed: "The push service refused the message. Turn push off and on again on this device.",
};

export async function sendTestPush(): Promise<{ ok: boolean; message: string }> {
  // The proxy already checked the allow-list; check the session again because
  // server actions are callable by POST from anywhere the page is reachable.
  const { user } = await getSession();
  if (!user) return { ok: false, message: "You’re signed out. Sign in again." };

  const result = await sendPushToUser(user.id, {
    kind: "test",
    dedupeKey: String(Date.now()),
    title: "Vault",
    body: "Test push. Notifications from Vault will look like this.",
    url: "/settings",
  });

  if (result.skipped) return { ok: false, message: MESSAGES[result.skipped] };
  return { ok: true, message: `Sent to ${result.sent} device${result.sent === 1 ? "" : "s"}.` };
}
