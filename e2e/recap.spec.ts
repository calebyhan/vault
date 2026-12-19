import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";

// Home's weekly recap card on the seeded scenario (moved to today). Recaps are written through the
// manual cron trigger, the same path the tick takes, with no model configured: the template.

/** Monday of last week in New York (the seeded time zone), as YYYY-MM-DD. */
function lastMonday(): string {
  const ny = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const d = new Date(`${ny}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7);
  return d.toISOString().slice(0, 10);
}
const weekBefore = (monday: string) => {
  const d = new Date(`${monday}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
};

test.describe("weekly recap card", () => {
  const admin = createClient(E2E.supabaseUrl, E2E.secretKey, { auth: { persistSession: false } });
  const auth = { Authorization: `Bearer ${E2E.cronSecret}` };

  test.beforeEach(async ({ context, baseURL, request }) => {
    await admin.from("ai_recaps").delete().eq("user_id", E2E.allowedUser.id);
    for (const week of [weekBefore(lastMonday()), lastMonday()]) {
      expect((await request.post(`/api/cron/recap?week=${week}`, { headers: auth })).status()).toBe(200);
    }
    await signInAs(context, E2E.allowedUser, baseURL!);
  });

  test.afterAll(async () => {
    await admin.from("ai_recaps").delete().eq("user_id", E2E.allowedUser.id);
    await admin.from("alerts").delete().eq("user_id", E2E.allowedUser.id).eq("type", "weekly_recap");
  });

  test("shows last week's recap with its source, the numbers behind it, and earlier weeks", async ({ page }) => {
    await page.goto("/home");
    const card = page.getByRole("region", { name: /^Last week, / });
    await expect(card).toContainText(/You spent \$\d+ last week/);
    await expect(card).toContainText("Template · AI unavailable");
    await expectNoSeriousA11yViolations(page);

    await card.getByRole("button", { name: "See the numbers" }).click();
    const sheet = page.getByRole("dialog", { name: "The numbers behind last week" });
    await expect(sheet.getByRole("region", { name: "Spending" })).toContainText("Usual everyday week");
    await expectNoSeriousA11yViolations(page);
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();

    await card.getByText("Earlier recaps").click();
    await expect(card.getByRole("heading", { name: /^Week of / })).toBeVisible();

    const body = card.getByText(/You spent \$\d+ last week/).first();
    await card.getByRole("button", { name: "Hide recap" }).click();
    await expect(body).toBeHidden();
    await card.getByRole("button", { name: "Show recap" }).click();
    await expect(body).toBeVisible();
  });

  test("regenerates up to 3 times a week", async ({ page }) => {
    await page.goto("/home");
    const card = page.getByRole("region", { name: /^Last week, / });
    await card.getByRole("button", { name: "Regenerate (3 left)" }).click();
    await expect(card.getByRole("status")).toHaveText("Rewritten.");
    await expect(card.getByRole("button", { name: "Regenerate (2 left)" })).toBeVisible();
  });

  test("its push row never shows in Needs attention", async ({ page }) => {
    await admin.from("alerts").upsert(
      {
        user_id: E2E.allowedUser.id,
        type: "weekly_recap",
        dedupe_key: lastMonday(),
        payload: { title: "Last week: recap push title", body: "x", url: "/home#recap" },
      },
      { onConflict: "user_id,type,dedupe_key" }
    );
    await page.goto("/home");
    await expect(page.getByRole("region", { name: /^Last week, / })).toBeVisible();
    await expect(page.getByText("Last week: recap push title")).toHaveCount(0);
  });
});
