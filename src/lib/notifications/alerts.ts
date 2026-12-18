import type { SupabaseClient } from "@supabase/supabase-js";
import type { AlertType, VaultPush } from "./push";
import { isWithinQuietHours } from "./quiet-hours";
import type { SendResult } from "./send";

// Every alert is a row in `alerts` (the Home inbox); push is just one way of delivering it.
// The (user_id, type, dedupe_key) unique constraint makes each alert fire once.
// Quiet hours (default 22:00–08:00) hold every alert except a broken connection; held alerts
// keep pushed_at = null and the notifications cron delivers them after quiet hours (M3).

type QuietSettings = { quiet_hours_start: string; quiet_hours_end: string; time_zone: string } | null;

const DEFAULT_QUIET: NonNullable<QuietSettings> = {
  quiet_hours_start: "22:00",
  quiet_hours_end: "08:00",
  time_zone: "America/New_York",
};

export function pushTiming(type: AlertType, now: Date, settings: QuietSettings): "now" | "hold" {
  if (type === "connection_broken") return "now";
  const s = settings ?? DEFAULT_QUIET;
  return isWithinQuietHours(now, { start: s.quiet_hours_start, end: s.quiet_hours_end, timeZone: s.time_zone }) ? "hold" : "now";
}

export type AlertInput = {
  userId: string;
  type: AlertType;
  dedupeKey: string;
  title: string;
  body: string;
  url: string;
  payload?: Record<string, unknown>;
};

export async function deliverAlert(
  db: SupabaseClient,
  alert: AlertInput,
  opts: { now?: Date; send?: (userId: string, push: VaultPush) => Promise<SendResult> } = {}
): Promise<{ created: boolean; pushed: boolean }> {
  const now = opts.now ?? new Date();
  const { data: inserted, error } = await db
    .from("alerts")
    .upsert(
      {
        user_id: alert.userId,
        type: alert.type,
        dedupe_key: alert.dedupeKey,
        payload: { ...alert.payload, title: alert.title, body: alert.body, url: alert.url },
      },
      { onConflict: "user_id,type,dedupe_key", ignoreDuplicates: true }
    )
    .select("id");
  if (error) throw new Error(`alert insert failed: ${error.message}`);
  const id = inserted?.[0]?.id as string | undefined;
  if (!id) return { created: false, pushed: false };

  const { data: settings } = await db
    .from("settings")
    .select("quiet_hours_start, quiet_hours_end, time_zone")
    .eq("user_id", alert.userId)
    .maybeSingle();
  if (pushTiming(alert.type, now, settings as QuietSettings) === "hold") return { created: true, pushed: false };

  const send = opts.send ?? (await import("./send")).sendPushToUser;
  const result = await send(alert.userId, {
    kind: alert.type,
    dedupeKey: alert.dedupeKey,
    title: alert.title,
    body: alert.body,
    url: alert.url,
  });
  if (result.sent > 0) {
    await db.from("alerts").update({ pushed_at: now.toISOString() }).eq("id", id);
    return { created: true, pushed: true };
  }
  return { created: true, pushed: false };
}
