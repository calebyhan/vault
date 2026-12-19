import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_SETTINGS } from "@/lib/finance/types";
import { safeTimeZone } from "@/lib/time-zone";
import { buildRecapCard, type RecapCard, type RecapRow } from "@/lib/views/recap";

/** Home's recap card: the latest recap and up to 4 earlier ones, read with the user's own client (RLS). */
export async function getRecapCard(db: SupabaseClient, userId: string, now: Date): Promise<RecapCard | null> {
  const [settings, rows] = await Promise.all([
    db.from("settings").select("time_zone").eq("user_id", userId).maybeSingle(),
    db
      .from("ai_recaps")
      .select("week_start, status, body, source, model, facts, regenerations")
      .eq("user_id", userId)
      .order("week_start", { ascending: false })
      .limit(6),
  ]);
  if (rows.error) throw new Error(`Couldn't load recaps: ${rows.error.message}`);
  const timeZone = safeTimeZone((settings.data as { time_zone?: string } | null)?.time_zone ?? null, DEFAULT_SETTINGS.timeZone);
  return buildRecapCard((rows.data ?? []) as RecapRow[], now, timeZone);
}
