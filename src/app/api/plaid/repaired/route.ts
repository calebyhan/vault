import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { syncDeps } from "@/lib/plaid/server";
import { syncItem } from "@/lib/plaid/sync";
import { createAdminClient, getSession } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 300;

// Called after Link update mode succeeds (Reconnect, "Add account", or Renew for access about to end). Update mode never creates
// an Item, so nothing is exchanged: clear the repair state and sync. If the bank is still
// unhappy, the sync puts the Item straight back into needs_repair.

const Body = z.object({ itemId: z.string().uuid(), accountsAdded: z.boolean().optional() });

export async function POST(request: NextRequest) {
  const { user } = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const patch: Record<string, unknown> = { status: "ok", error_code: null };
  if (parsed.data.accountsAdded) patch.new_accounts_available = false;

  const { data, error } = await createAdminClient()
    .from("plaid_items")
    .update(patch)
    .eq("id", parsed.data.itemId)
    .eq("user_id", user.id)
    .neq("status", "revoked")
    .select("id");
  if (error) return NextResponse.json({ error: "Couldn’t update the connection" }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: "Not found" }, { status: 404 });

  after(() => syncItem(parsed.data.itemId, syncDeps()).then(() => undefined));
  return NextResponse.json({ ok: true });
}
