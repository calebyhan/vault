import { describe, expect, it, vi } from "vitest";
import { otherKeys, signWebhook, testGetKey } from "@/test/webhook-jwt";
import { handlePlaidWebhook, type WebhookHandlerDeps } from "../webhook-handler";

const NOW = Date.parse("2026-12-18T12:00:00Z");

function body(obj: Record<string, unknown>) {
  return JSON.stringify(obj, null, 2);
}

function fakeDeps(item: { id: string; status: string } | null = { id: "row-1", status: "ok" }) {
  const updates: Record<string, unknown>[] = [];
  const deps: WebhookHandlerDeps & { updates: typeof updates } = {
    updates,
    getKey: testGetKey,
    findItem: vi.fn(async () => item),
    patchItem: vi.fn(async (_id, patch) => {
      updates.push(patch);
    }),
    markForRepair: vi.fn(async () => {}),
    scheduleSync: vi.fn(),
  };
  return deps;
}

describe("handlePlaidWebhook", () => {
  const syncBody = body({
    webhook_type: "TRANSACTIONS",
    webhook_code: "SYNC_UPDATES_AVAILABLE",
    item_id: "item-sandbox-1",
    initial_update_complete: true,
    historical_update_complete: true,
  });

  it("verifies, records the update flags and schedules a sync (Gate A: historical_update_complete from the webhook)", async () => {
    const deps = fakeDeps();
    const res = await handlePlaidWebhook({ rawBody: syncBody, jwt: signWebhook(syncBody, { iatMs: NOW }), nowMs: NOW }, deps);
    expect(res.status).toBe(200);
    expect(deps.findItem).toHaveBeenCalledWith("item-sandbox-1");
    expect(deps.updates).toEqual([{ initial_update_complete: true, historical_update_complete: true }]);
    expect(deps.scheduleSync).toHaveBeenCalledWith("row-1");
  });

  it.each([
    ["no JWT", null],
    ["a JWT signed by another key", "other"],
    ["a stale JWT", "stale"],
    ["a JWT for a different body", "body"],
  ])("rejects %s before any database access (Gate A)", async (_label, kind) => {
    const deps = fakeDeps();
    const jwt =
      kind === null
        ? null
        : kind === "other"
          ? signWebhook(syncBody, { iatMs: NOW, key: otherKeys.privateKey })
          : kind === "stale"
            ? signWebhook(syncBody, { iatMs: NOW - 6 * 60_000 })
            : signWebhook(syncBody.replace("item-sandbox-1", "item-sandbox-2"), { iatMs: NOW });

    const res = await handlePlaidWebhook({ rawBody: syncBody, jwt, nowMs: NOW }, deps);

    expect(res.status).toBe(401);
    expect(deps.findItem).not.toHaveBeenCalled();
    expect(deps.patchItem).not.toHaveBeenCalled();
    expect(deps.markForRepair).not.toHaveBeenCalled();
    expect(deps.scheduleSync).not.toHaveBeenCalled();
  });

  it("asks for repair on ITEM ERROR (ITEM_LOGIN_REQUIRED)", async () => {
    const raw = body({
      webhook_type: "ITEM",
      webhook_code: "ERROR",
      item_id: "item-sandbox-1",
      error: { error_type: "ITEM_ERROR", error_code: "ITEM_LOGIN_REQUIRED", error_message: "x" },
    });
    const deps = fakeDeps();
    const res = await handlePlaidWebhook({ rawBody: raw, jwt: signWebhook(raw, { iatMs: NOW }), nowMs: NOW }, deps);
    expect(res.status).toBe(200);
    expect(deps.markForRepair).toHaveBeenCalledWith("row-1", "ITEM_LOGIN_REQUIRED");
    expect(deps.scheduleSync).not.toHaveBeenCalled();
  });

  it("acknowledges webhooks for unknown or revoked Items without acting", async () => {
    for (const item of [null, { id: "row-1", status: "revoked" }]) {
      const deps = fakeDeps(item);
      const res = await handlePlaidWebhook({ rawBody: syncBody, jwt: signWebhook(syncBody, { iatMs: NOW }), nowMs: NOW }, deps);
      expect(res.status).toBe(200);
      expect(deps.scheduleSync).not.toHaveBeenCalled();
      expect(deps.patchItem).not.toHaveBeenCalled();
    }
  });

  it("returns 400 for a verified body that isn't a Plaid webhook", async () => {
    const raw = body({ hello: "world" });
    const deps = fakeDeps();
    const res = await handlePlaidWebhook({ rawBody: raw, jwt: signWebhook(raw, { iatMs: NOW }), nowMs: NOW }, deps);
    expect(res.status).toBe(400);
    expect(deps.findItem).not.toHaveBeenCalled();
  });
});
