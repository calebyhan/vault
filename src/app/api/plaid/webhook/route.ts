import { after, NextResponse, type NextRequest } from "next/server";
import { getWebhookVerificationKey } from "@/lib/plaid/client";
import { plaidErrorSummary } from "@/lib/plaid/redact";
import { alertConnectionBroken, syncDeps, syncStore } from "@/lib/plaid/server";
import { syncItem } from "@/lib/plaid/sync";
import { handlePlaidWebhook } from "@/lib/plaid/webhook-handler";
import { createAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 300;

// Public route (the proxy lets it through); it authenticates Plaid by the Plaid-Verification JWT.
// handlePlaidWebhook runs verifyPlaidWebhook (src/lib/plaid/webhook-verify.ts) before anything else and answers 401.
// react-doctor-disable-next-line react-doctor/webhook-signature-risk
export async function POST(request: NextRequest) {
  // The raw text, byte for byte: request_body_sha256 is whitespace-sensitive.
  const rawBody = await request.text();

  const result = await handlePlaidWebhook(
    { rawBody, jwt: request.headers.get("plaid-verification"), nowMs: Date.now() },
    {
      getKey: getWebhookVerificationKey,
      findItem: async (plaidItemId) => {
        const { data } = await createAdminClient()
          .from("plaid_items")
          .select("id, status")
          .eq("plaid_item_id", plaidItemId)
          .maybeSingle();
        return data;
      },
      patchItem: async (itemId, patch) => {
        const { error } = await createAdminClient().from("plaid_items").update(patch).eq("id", itemId);
        if (error) throw new Error(`webhook patch failed: ${error.message}`);
      },
      markForRepair: async (itemId, code) => {
        const db = createAdminClient();
        const store = syncStore(db);
        await store.markFailed(itemId, code, true);
        await alertConnectionBroken(db, await store.loadItem(itemId), code);
      },
      scheduleSync: (itemId) => {
        after(async () => {
          try {
            await syncItem(itemId, syncDeps());
          } catch (err) {
            console.error("[plaid webhook] sync failed", { itemId, ...plaidErrorSummary(err) });
          }
        });
      },
    }
  ).catch((err) => {
    console.error("[plaid webhook] handler failed", plaidErrorSummary(err));
    // A 5xx makes Plaid retry later, which is what we want for a transient failure.
    return { status: 500, body: { error: "Webhook handling failed" } };
  });

  return NextResponse.json(result.body, { status: result.status });
}
