import { NextResponse } from "next/server";
import { getPlaidClient } from "@/lib/plaid/client";
import { plaidErrorSummary } from "@/lib/plaid/redact";
import { shouldRequestRefresh } from "@/lib/plaid/refresh";
import { syncDeps, syncStore } from "@/lib/plaid/server";
import { syncItem } from "@/lib/plaid/sync";
import { createAdminClient, getSession } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 300;

// "Sync now" (Home's status line and Accounts): ask each bank for fresh data (once an hour per Item), then run
// syncItem for whatever Plaid already has. New data from the refresh arrives later through the
// usual SYNC_UPDATES_AVAILABLE webhook.
export async function POST() {
  const { user } = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const db = createAdminClient();
  const { data: items, error } = await db
    .from("plaid_items")
    .select("id, institution_name, products, refresh_requested_at")
    .eq("user_id", user.id)
    .neq("status", "revoked");
  if (error) return NextResponse.json({ error: "Couldn’t load connections" }, { status: 500 });

  const now = Date.now();
  const store = syncStore(db);
  const deps = syncDeps();

  // Items are independent (each has its own lease), so run them side by side to stay well
  // inside the 300 s function limit.
  const results = await Promise.all(
    (items ?? []).map(async (item) => {
      let refreshed = false;
      if (shouldRequestRefresh(item.refresh_requested_at, item.products, now)) {
        try {
          const { accessToken } = await store.loadItem(item.id);
          await getPlaidClient().transactions.refresh({ access_token: accessToken });
          await db.from("plaid_items").update({ refresh_requested_at: new Date(now).toISOString() }).eq("id", item.id);
          refreshed = true;
        } catch (err) {
          // A failed refresh doesn't stop the sync; syncItem records any Item error itself.
          console.error("[plaid] refresh failed", { itemId: item.id, ...plaidErrorSummary(err) });
        }
      }
      const result = await syncItem(item.id, deps);
      return { itemId: item.id, institution: String(item.institution_name), refreshed, outcome: result.outcome, added: result.added };
    })
  );

  return NextResponse.json({ ok: true, results });
}
