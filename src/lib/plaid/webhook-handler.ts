import { planWebhook, type ItemPatch } from "./webhooks";
import { verifyPlaidWebhook, type VerificationKey } from "./webhook-verify";

// The webhook route's logic with its I/O injected. Order matters: the JWT is verified before
// anything touches the database (Gate A).

export type WebhookHandlerDeps = {
  getKey: (kid: string) => Promise<VerificationKey | null>;
  findItem: (plaidItemId: string) => Promise<{ id: string; status: string } | null>;
  patchItem: (itemId: string, patch: ItemPatch) => Promise<void>;
  markForRepair: (itemId: string, code: string) => Promise<void>;
  /** Runs syncItem after the response is sent. */
  scheduleSync: (itemId: string) => void;
};

export type WebhookResponse = { status: number; body: Record<string, unknown> };

export async function handlePlaidWebhook(
  input: { rawBody: string; jwt: string | null; nowMs: number },
  deps: WebhookHandlerDeps
): Promise<WebhookResponse> {
  const verified = await verifyPlaidWebhook({ rawBody: input.rawBody, jwt: input.jwt, nowMs: input.nowMs, getKey: deps.getKey });
  if (!verified.ok) {
    console.warn("[plaid webhook] rejected", { reason: verified.reason });
    return { status: 401, body: { error: "Unverified webhook" } };
  }

  let plan;
  try {
    plan = planWebhook(JSON.parse(input.rawBody));
  } catch {
    return { status: 400, body: { error: "Not a Plaid webhook" } };
  }
  if (!plan) return { status: 200, body: { ok: true, ignored: true } };

  const item = await deps.findItem(plan.plaidItemId);
  if (!item || item.status === "revoked") return { status: 200, body: { ok: true, ignored: true } };

  if (plan.patch) await deps.patchItem(item.id, plan.patch);
  if (plan.repair) await deps.markForRepair(item.id, plan.repair);
  if (plan.sync) deps.scheduleSync(item.id);

  return { status: 200, body: { ok: true } };
}
