import { expect, test } from "@playwright/test";
import { signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";

test.describe("app shell", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
  });

  for (const [path, heading] of [
    ["/home", "Home"],
    ["/activity", "Activity"],
    ["/spending", "Spending"],
    ["/recurring", "Recurring"],
    ["/accounts", "Accounts"],
  ] as const) {
    test(`${path} renders on paper with the tab marked current, and passes axe`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();

      const nav = page.getByRole("navigation", { name: "Primary" }).locator("visible=true");
      await expect(nav.locator('[aria-current="page"]')).toHaveAttribute("href", path);
      await expect(page.locator("body")).toHaveCSS("background-color", "rgb(230, 235, 229)");

      await expectNoSeriousA11yViolations(page);
    });
  }

  test("the tab bar moves between tabs", async ({ page }) => {
    await page.goto("/home");
    const nav = page.getByRole("navigation", { name: "Primary" }).locator("visible=true");
    await nav.getByRole("link", { name: "Accounts" }).click();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  });

  test("settings is the gear on Accounts on a phone, and in the sidebar on a desktop", async ({ page }) => {
    await page.goto("/accounts");
    const nav = page.getByRole("navigation", { name: "Primary" }).locator("visible=true");
    await expect(nav.getByRole("link")).toHaveText(["Home", "Activity", "Spending", "Recurring", "Accounts"]);
    await page.getByRole("main").getByRole("link", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await page.getByRole("main").getByRole("link", { name: "Accounts" }).click();
    await expect(page).toHaveURL(/\/accounts$/);

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByRole("main").getByRole("link", { name: "Settings" })).toBeHidden();
    await nav.getByRole("link", { name: "Settings" }).click();
    await expect(nav.locator('[aria-current="page"]')).toHaveAttribute("href", "/settings");
  });

  test("settings shows push controls and sign-out", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
    await expect(page.getByText(/^Off\./)).toBeVisible();
    await expect(page.getByRole("button", { name: "Send test push" })).toBeDisabled();

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/home");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("money uses tabular figures", async ({ page }) => {
    await page.goto("/home");
    await expect(page.locator("body")).toHaveCSS("font-variant-numeric", "tabular-nums");
  });
});
