"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { sendPushToUser, type SendResult } from "@/lib/notifications/send";
import { parseSettingsForm } from "@/lib/settings/form";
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

// --- M3: safe to spend, alert thresholds and per-alert switches -------------------------------

export type SaveSettingsState = { status: "idle" | "saved" | "error"; message: string; errors: Record<string, string> };

/** The Safe to spend and Alerts form. Bounds and messages live in lib/settings/form (tested). */
export async function saveSettings(_prev: SaveSettingsState, formData: FormData): Promise<SaveSettingsState> {
  const { supabase, user } = await getSession();
  if (!user) return { status: "error", message: "You’re signed out. Sign in again.", errors: {} };
  const field = (name: string) => String(formData.get(name) ?? "");
  const parsed = parseSettingsForm({
    buffer: field("buffer"),
    billsHorizonDays: field("billsHorizonDays"),
    nextIncomeDate: field("nextIncomeDate"),
    largeCharge: field("largeCharge"),
    medianMultiple: field("medianMultiple"),
    utilizationPct: field("utilizationPct"),
    quietStart: field("quietStart"),
    quietEnd: field("quietEnd"),
    timeZone: field("timeZone"),
  });
  if (!parsed.ok) return { status: "error", message: "Some settings need fixing.", errors: parsed.errors };
  const { error } = await supabase.from("settings").upsert({ user_id: user.id, ...parsed.row }, { onConflict: "user_id" });
  if (error) {
    console.error("[settings] save failed", { code: error.code, message: error.message });
    return { status: "error", message: "Couldn’t save. Try again.", errors: {} };
  }
  revalidatePath("/", "layout");
  return { status: "saved", message: "Saved.", errors: {} };
}

/** Counts toward safe to spend: checking and savings only (plan: Account sheet). */
export async function setSpendingCash(accountId: string, value: boolean): Promise<{ ok: boolean }> {
  const { supabase, user } = await getSession();
  if (!user || !z.string().uuid().safeParse(accountId).success) return { ok: false };
  const { data, error } = await supabase
    .from("accounts")
    .update({ is_spending_cash: value })
    .eq("id", accountId)
    .eq("type", "depository")
    .select("id");
  if (error || (data?.length ?? 0) === 0) return { ok: false };
  revalidatePath("/", "layout");
  return { ok: true };
}

const SWITCHABLE = [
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

/** One alert type's push switch in notification_preferences. */
export async function setAlertType(type: string, enabled: boolean): Promise<{ ok: boolean }> {
  const { supabase, user } = await getSession();
  const parsed = z.enum(SWITCHABLE).safeParse(type);
  if (!user || !parsed.success) return { ok: false };
  const { error } = await supabase
    .from("notification_preferences")
    .upsert({ user_id: user.id, [`${parsed.data}_enabled`]: enabled, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) {
    console.error("[settings] alert switch failed", { code: error.code, message: error.message });
    return { ok: false };
  }
  revalidatePath("/settings");
  return { ok: true };
}
