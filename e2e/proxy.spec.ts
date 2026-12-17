import { expect, test } from "@playwright/test";
import { authCookieNames, signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";

test.describe("proxy", () => {
  test("signed out: pages redirect to /login and keep where I was going", async ({ page }) => {
    await page.goto("/activity?cat=FOOD_AND_DRINK");
    await expect(page).toHaveURL(/\/login\?next=%2Factivity%3Fcat%3DFOOD_AND_DRINK$/);
    await expect(page.getByRole("heading", { name: "Vault" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });

  test("signed out: API routes answer 401 instead of redirecting", async ({ request }) => {
    const response = await request.post("/api/notifications/subscriptions", { data: {}, maxRedirects: 0 });
    expect(response.status()).toBe(401);
  });

  test("a different user's session is signed out and gets a 403", async ({ page, context, baseURL }) => {
    await signInAs(context, E2E.otherUser, baseURL!);
    expect(await authCookieNames(context)).not.toEqual([]);

    const response = await page.goto("/home");
    expect(response?.status()).toBe(403);
    await expect(page.getByText("This Vault is private")).toBeVisible();

    // The 403 cleared the session cookies, so the next visit is a plain signed-out one.
    expect(await authCookieNames(context)).toEqual([]);
    await page.goto("/home");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("the allowed user gets in", async ({ page, context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/home$/);
    await expect(page.getByRole("heading", { name: "Link your first bank" })).toBeVisible();
  });
});
