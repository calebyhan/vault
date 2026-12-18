import type { SupabaseClient } from "@supabase/supabase-js";
import { buildRecurring, type RecurringView } from "@/lib/views/recurring";
import { loadFinance } from "./finance";

/** Recurring tab data, read with the user's own client (RLS). */
export async function getRecurringView(db: SupabaseClient, userId: string, now: Date): Promise<RecurringView> {
  const [data, aliases] = await Promise.all([
    loadFinance(db, userId, now),
    db.from("counterparty_aliases").select("merchant_key, alias").eq("user_id", userId),
  ]);
  if (aliases.error) throw new Error(`Couldn't load source names: ${aliases.error.message}`);
  return buildRecurring(
    data,
    (aliases.data ?? []).map((a) => ({ merchantKey: a.merchant_key as string, alias: a.alias as string })),
    now
  );
}
