import { expect, test } from "@playwright/test";
import { signInAs } from "./support/auth";
import { E2E } from "./support/constants";

// The service worker keeps the last Home it loaded (network first, cache as fallback), and the
// offline notice says how old that copy is.
test.describe("offline", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
  });

  test("an offline launch shows the last Home, labeled with when it was loaded", async ({ page, context }) => {
    await page.goto("/home");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    // Load again under the worker's control, so this copy goes into its cache.
    await page.reload();
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    await page.reload();
    const hero = page.getByRole("button", { name: /Show how it adds up$/ });
    await expect(hero).toBeVisible();

    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.getByRole("dialog", { name: /^Offline, as of \d{1,2}:\d{2} [ap]m$/ })).toBeVisible();
      await expect(hero).toContainText("$1,014");
    } finally {
      await context.setOffline(false);
    }
  });
});
