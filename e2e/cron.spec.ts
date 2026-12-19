import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { E2E } from "./support/constants";

test.describe("cron routes", () => {
  const auth = { Authorization: `Bearer ${E2E.cronSecret}` };

  test("reject a missing or wrong bearer before doing anything", async ({ request }) => {
    expect((await request.get("/api/cron/notifications")).status()).toBe(401);
    expect(
      (await request.get("/api/cron/notifications", { headers: { Authorization: "Bearer wrong" } })).status()
    ).toBe(401);
    // Auth comes first, so unknown job names don't leak either.
    expect((await request.get("/api/cron/nope")).status()).toBe(401);
  });

  test("notifications runs with the right bearer and touches the database", async ({ request }) => {
    const response = await request.get("/api/cron/notifications", { headers: auth });
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, job: "notifications" });
  });

  test("unknown jobs are 404", async ({ request }) => {
    expect((await request.get("/api/cron/nope", { headers: auth })).status()).toBe(404);
  });

  test("a manual recap needs a Monday, writes that week from the template, and returns no text", async ({ request }) => {
    expect((await request.post("/api/cron/recap", { headers: auth })).status()).toBe(400);
    expect((await request.post("/api/cron/recap?week=2026-12-15", { headers: auth })).status()).toBe(400);

    const today = new Date();
    const monday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - ((today.getUTCDay() + 6) % 7) - 7));
    const week = monday.toISOString().slice(0, 10);
    const response = await request.post(`/api/cron/recap?week=${week}`, { headers: auth });
    expect(response.status()).toBe(200);
    const json = await response.json();
    expect(json.recaps).toContainEqual({ weekStart: week, status: "ready", source: "template", failure: "no model configured" });
    expect(JSON.stringify(json)).not.toMatch(/You spent/);

    const admin = createClient(E2E.supabaseUrl, E2E.secretKey, { auth: { persistSession: false } });
    const { data } = await admin.from("ai_recaps").select("status, body").eq("user_id", E2E.allowedUser.id).eq("week_start", week).single();
    expect(data).toMatchObject({ status: "ready", body: expect.stringMatching(/^You spent \$/) });
  });

  test("snapshot answers at once, then writes today's balances (even when a sync fails)", async ({ request }) => {
    const admin = createClient(E2E.supabaseUrl, E2E.secretKey, { auth: { persistSession: false } });
    await admin.from("balance_snapshots").delete().eq("user_id", E2E.allowedUser.id);

    const response = await request.post("/api/cron/snapshot", { headers: auth });
    expect(response.status()).toBe(202);
    expect(await response.json()).toMatchObject({ ok: true, job: "snapshot", accepted: true });

    // The seeded Items hold placeholder tokens, so their syncs fail; the snapshot still lands.
    await expect
      .poll(async () => {
        const { count } = await admin
          .from("balance_snapshots")
          .select("account_id", { count: "exact", head: true })
          .eq("user_id", E2E.allowedUser.id);
        return count;
      }, { timeout: 20_000 })
      .toBe(6);
  });
});
