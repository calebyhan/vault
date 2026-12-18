import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getPlaidClient } from "@/lib/plaid/client";
import { slotDecision } from "@/lib/plaid/item-guard";
import { countItems, linkTokenRequest } from "@/lib/plaid/link";
import { plaidErrorSummary } from "@/lib/plaid/redact";
import { syncStore, webhookUrl } from "@/lib/plaid/server";
import { createAdminClient, getSession } from "@/lib/supabase/server";

export const runtime = "nodejs";

const Body = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("new"), kind: z.enum(["banking", "investments"]) }),
  z.object({ mode: z.literal("update"), itemId: z.string().uuid(), accountSelection: z.boolean().optional() }),
]);

export async function POST(request: NextRequest) {
  const { user } = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const body = parsed.data;
  const db = createAdminClient();

  try {
    if (body.mode === "new") {
      // Step 2: refuse before Link even opens when the usable slots are gone.
      const decision = slotDecision(await countItems(db, user.id));
      if (!decision.allowed) return NextResponse.json({ error: decision.reason }, { status: 409 });
      const res = await getPlaidClient().link.createToken(
        linkTokenRequest({ mode: "new", kind: body.kind, userId: user.id, webhookUrl: webhookUrl() })
      );
      return NextResponse.json({ linkToken: res.link_token, confirm: decision.confirm });
    }

    const { data: owned } = await db.from("plaid_items").select("id").eq("id", body.itemId).eq("user_id", user.id).maybeSingle();
    if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const item = await syncStore(db).loadItem(body.itemId);
    const res = await getPlaidClient().link.createToken(
      linkTokenRequest({
        mode: "update",
        accessToken: item.accessToken,
        accountSelection: body.accountSelection,
        userId: user.id,
        webhookUrl: webhookUrl(),
      })
    );
    return NextResponse.json({ linkToken: res.link_token });
  } catch (err) {
    console.error("[plaid] link token failed", plaidErrorSummary(err));
    return NextResponse.json({ error: "Couldn’t start Plaid Link. Try again." }, { status: 502 });
  }
}
