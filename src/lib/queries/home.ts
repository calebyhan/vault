import type { SupabaseClient } from "@supabase/supabase-js";
import { buildHome, type AlertRow, type HomeView } from "@/lib/views/home";
import { loadFinance } from "./finance";

/** Home tab data, read with the user's own client (RLS). */
export async function getHomeView(db: SupabaseClient, userId: string, now: Date): Promise<HomeView> {
  const [data, alerts] = await Promise.all([
    loadFinance(db, userId, now),
    db
      .from("alerts")
      .select("id, type, created_at, payload")
      .eq("user_id", userId)
      // The recap has its own card and a bank's access ending its own banner; their alert rows only carry the push.
      .not("type", "in", "(weekly_recap,consent_expiring)")
      .is("dismissed_at", null)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  if (alerts.error) throw new Error(`Couldn't load alerts: ${alerts.error.message}`);
  return buildHome(data, (alerts.data ?? []) as AlertRow[], now);
}
