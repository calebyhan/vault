import { expect, test, type Page, type Route } from "@playwright/test";
import { signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";
import { withoutReadAccess } from "./support/db";

// Loading and error states (plan: M5). A tab switch fetches the page's data as an RSC request:
// holding it back shows the tab's skeleton. The error boundary needs the server itself to fail
// (a failed RSC request just falls back to a full page load), so that test takes a table away.

/** The navigation's own RSC request for `path` (not a prefetch, not the document). */
const isPageData = (route: Route, path: string) => {
  const request = route.request();
  const headers = request.headers();
  return new URL(request.url()).pathname === path && headers["rsc"] === "1" && !headers["next-router-prefetch"];
};

async function goByTabBar(page: Page, label: string) {
  await page.getByRole("navigation", { name: "Primary" }).locator("visible=true").getByRole("link", { name: label }).click();
}

test.describe("loading and error states", () => {
  // Once the service worker controls the page, fetches go through it and page.route never sees them.
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
  });

  test("a slow tab shows its skeleton under its real title, then the page", async ({ page }) => {
    await page.goto("/home");
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/activity**", async (route) => {
      if (isPageData(route, "/activity")) await held;
      await route.continue();
    });

    await goByTabBar(page, "Activity");
    await expect(page.getByRole("heading", { level: 1, name: "Activity" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Loading Activity…" })).toBeAttached();
    await expect(page.locator('[aria-busy="true"]')).toBeVisible();
    await expectNoSeriousA11yViolations(page);

    release();
    await expect(page.getByRole("search", { name: "Search and filter transactions" })).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  });

  test("a tab whose data fails says so, keeps the tab bar, gives a reference, and Try again loads it", async ({ page }) => {
    await page.goto("/home");
    let tryAgain!: () => Promise<void>;
    // The radar's query really fails on the server (no read access), so the page throws while rendering.
    await withoutReadAccess("recurring_streams", async () => {
      await goByTabBar(page, "Recurring");
      const alert = page.getByRole("alert").filter({ hasText: "Couldn’t load Recurring" });
      await expect(alert).toBeVisible();
      await expect(alert).toContainText("Trying again usually fixes it.");
      // The server's digest, never its message (which names the table and the failure).
      await expect(alert).toContainText(/Reference \w+/);
      await expect(alert).not.toContainText("permission denied");
      await expect(page.getByRole("heading", { level: 1, name: "Recurring" })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Primary" }).locator("visible=true")).toBeVisible();
      await expectNoSeriousA11yViolations(page);
      tryAgain = () => alert.getByRole("button", { name: "Try again" }).click();
    });

    await tryAgain();
    await expect(page.getByText(/a month$/).first()).toBeVisible();
    // Next's route announcer is a role="alert" too; only the error must be gone.
    await expect(page.getByRole("alert").filter({ hasText: "Couldn’t load" })).toHaveCount(0);
  });
});
