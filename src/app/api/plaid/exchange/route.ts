import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getTokenEncryptionKey } from "@/lib/env";
import { exchangeAndStore } from "@/lib/plaid/link";
import { plaidErrorSummary } from "@/lib/plaid/redact";
import { linkPlaid, syncDeps, syncStore } from "@/lib/plaid/server";
import { syncItem } from "@/lib/plaid/sync";
import { createAdminClient, getSession } from "@/lib/supabase/server";

export const runtime = "nodejs";
// The first sync runs in after(); Vercel Hobby allows up to 300 s.
export const maxDuration = 300;

const Body = z.object({
  publicToken: z.string().min(1),
  institution: z.object({ id: z.string().min(1), name: z.string().min(1) }),
  kind: z.enum(["banking", "investments"]),
});

export async function POST(request: NextRequest) {
  const { user } = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { publicToken, institution, kind } = parsed.data;
  const db = createAdminClient();

  try {
    const result = await exchangeAndStore(
      { db, tokenKey: getTokenEncryptionKey(), plaid: linkPlaid(), store: syncStore(db) },
      { userId: user.id, publicToken, institutionId: institution.id, institutionName: institution.name, kind }
    );
    if (!result.ok) return NextResponse.json({ error: result.message, reason: result.reason }, { status: 409 });

    // Step 6: the first sync gets recent transactions; Plaid backfills the rest and sends
    // SYNC_UPDATES_AVAILABLE with historical_update_complete when 730 days are ready.
    after(async () => {
      const outcome = await syncItem(result.itemId, syncDeps());
      console.log("[plaid] first sync", { itemId: result.itemId, outcome: outcome.outcome, added: outcome.added });
    });
    return NextResponse.json({ itemId: result.itemId });
  } catch (err) {
    console.error("[plaid] exchange failed", plaidErrorSummary(err));
    return NextResponse.json({ error: "Linking didn’t finish. Check the Accounts tab before trying again." }, { status: 502 });
  }
}
