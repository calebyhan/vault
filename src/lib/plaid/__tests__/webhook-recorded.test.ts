import { describe, expect, it, vi } from "vitest";
import keys from "@/test/fixtures/plaid/webhooks/keys.json";
import webhooks from "@/test/fixtures/plaid/webhooks/webhooks.json";
import { handlePlaidWebhook, type WebhookHandlerDeps } from "../webhook-handler";
import { verifyPlaidWebhook, type VerificationKey } from "../webhook-verify";
import { planWebhook } from "../webhooks";

// Real Plaid-signed Sandbox webhooks (npm run record:webhook): body, Plaid-Verification JWT and the
// public key Plaid served for its kid. Proves the verifier and planner against Plaid's actual output.

type Captured = { rawBody: string; jwt: string; receivedAt: number };
const RECORDED = webhooks as unknown as Record<string, Captured>;
const KEYS = keys as unknown as Record<string, VerificationKey>;
const getKey = async (kid: string) => KEYS[kid] ?? null;

const verify = (c: Captured, overrides: Partial<{ rawBody: string; nowMs: number; getKey: typeof getKey }> = {}) =>
  verifyPlaidWebhook({ rawBody: c.rawBody, jwt: c.jwt, nowMs: c.receivedAt, getKey, ...overrides });

describe("recorded Plaid webhooks", () => {
  it("covers the webhooks vault acts on", () => {
    expect(Object.keys(RECORDED)).toEqual(
      expect.arrayContaining(["sync_updates_available", "login_repaired", "pending_expiration", "user_permission_revoked", "error_item_login_required"])
    );
  });

  it.each(Object.keys(RECORDED))("%s verifies against Plaid's key", async (name) => {
    expect(await verify(RECORDED[name])).toEqual({ ok: true });
  });

  it("rejects a recorded body with one character changed", async () => {
    const c = RECORDED.sync_updates_available;
    const tampered = c.rawBody.replace('"initial_update_complete": true', '"initial_update_complete": fals');
    expect(tampered).not.toBe(c.rawBody);
    expect(await verify(c, { rawBody: tampered })).toMatchObject({ ok: false });
  });

  it("rejects a recorded webhook replayed six minutes later", async () => {
    const c = RECORDED.sync_updates_available;
    expect(await verify(c, { nowMs: c.receivedAt + 6 * 60_000 })).toMatchObject({ ok: false });
  });

  it("rejects when Plaid marks the key expired, or serves another key", async () => {
    const c = RECORDED.sync_updates_available;
    const [kid] = Object.keys(KEYS);
    expect(await verify(c, { getKey: async () => ({ ...KEYS[kid], expiredAt: 1 }) })).toMatchObject({ ok: false });
    const other = { ...KEYS[kid], jwk: { ...KEYS[kid].jwk, x: KEYS[kid].jwk.y, y: KEYS[kid].jwk.x } };
    expect(await verify(c, { getKey: async () => other })).toMatchObject({ ok: false });
  });

  it("plans each recorded webhook as the plan says", () => {
    const plan = (name: string) => planWebhook(JSON.parse(RECORDED[name].rawBody));
    expect(plan("sync_updates_available")).toMatchObject({ sync: true, patch: { initial_update_complete: true } });
    expect(plan("login_repaired")).toMatchObject({ sync: true, patch: { status: "ok", error_code: null } });
    expect(plan("user_permission_revoked")).toMatchObject({ repair: "USER_PERMISSION_REVOKED" });
    expect(plan("error_item_login_required")).toMatchObject({ repair: "ITEM_LOGIN_REQUIRED" });
    if (RECORDED.initial_update) expect(plan("initial_update")).toMatchObject({ sync: true });
  });

  it("PENDING_EXPIRATION needs repair and records when consent expires", () => {
    const body = JSON.parse(RECORDED.pending_expiration.rawBody);
    expect(planWebhook(body)).toMatchObject({
      repair: "PENDING_EXPIRATION",
      patch: { consent_expires_at: body.consent_expiration_time },
    });
  });

  it("the handler verifies, then repairs the Item, for the recorded ITEM_LOGIN_REQUIRED", async () => {
    const c = RECORDED.error_item_login_required;
    const deps: WebhookHandlerDeps = {
      getKey,
      findItem: vi.fn(async () => ({ id: "item-1", status: "ok" })),
      patchItem: vi.fn(async () => {}),
      markForRepair: vi.fn(async () => {}),
      scheduleSync: vi.fn(),
    };
    const res = await handlePlaidWebhook({ rawBody: c.rawBody, jwt: c.jwt, nowMs: c.receivedAt }, deps);
    expect(res.status).toBe(200);
    expect(deps.findItem).toHaveBeenCalledWith(JSON.parse(c.rawBody).item_id);
    expect(deps.markForRepair).toHaveBeenCalledWith("item-1", "ITEM_LOGIN_REQUIRED");

    const late = await handlePlaidWebhook({ rawBody: c.rawBody, jwt: c.jwt, nowMs: c.receivedAt + 6 * 60_000 }, deps);
    expect(late.status).toBe(401);
    expect(deps.findItem).toHaveBeenCalledTimes(1);
  });
});
