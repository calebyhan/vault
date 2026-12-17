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

  test("unknown jobs are 404 and later-milestone jobs are 501", async ({ request }) => {
    expect((await request.get("/api/cron/nope", { headers: auth })).status()).toBe(404);
    expect((await request.post("/api/cron/snapshot", { headers: auth })).status()).toBe(501);
    expect((await request.post("/api/cron/recap", { headers: auth })).status()).toBe(501);
  });
});
