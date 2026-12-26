import { expect, test } from "@playwright/test";
import { signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";

// Dark mode follows the device. The color tokens' contrast is unit-tested; this checks what's really
// drawn: axe's contrast rules on every page, and the sheet's backdrop.
test.use({ colorScheme: "dark" });

const STEEL = "rgb(21, 25, 28)";

test.describe("dark mode", () => {
  test("every page is steel and passes axe", async ({ page, context, baseURL }) => {
    await page.goto("/login");
    await expect(page.locator("body")).toHaveCSS("background-color", STEEL);
    await expectNoSeriousA11yViolations(page);

    await signInAs(context, E2E.allowedUser, baseURL!);
    for (const path of ["/home", "/activity", "/spending", "/spending/merchant?m=doordash", "/recurring", "/accounts", "/settings"]) {
      await page.goto(path);
      await expect(page.locator("main [aria-busy]")).toHaveCount(0);
      await expect(page.locator("body")).toHaveCSS("background-color", STEEL);
      await expectNoSeriousA11yViolations(page);
    }
  });

  test("a sheet darkens the page behind it, never lightens it", async ({ page, context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
    await page.goto("/home");
    await page.getByRole("button", { name: /Show how it adds up$/ }).click();
    const sheet = page.getByRole("dialog", { name: "How safe to spend adds up" });
    await expect(sheet).toBeVisible();
    expect(await sheet.evaluate((el) => getComputedStyle(el, "::backdrop").backgroundColor)).toBe("rgba(0, 0, 0, 0.6)");
    await expectNoSeriousA11yViolations(page);
  });

  test("the browser bar and the offline page follow too", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator('meta[name="theme-color"][media*="dark"]')).toHaveAttribute("content", "#15191C");
    await page.goto("/offline.html");
    await expect(page.locator("html")).toHaveCSS("background-color", STEEL);
    await expectNoSeriousA11yViolations(page);
  });

  test("placeholders are the soft ink of either mode (axe doesn't check them)", async ({ page, context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
    await page.goto("/activity");
    const search = page.getByLabel("Search merchants, notes and amounts");
    const color = () => search.evaluate((el) => getComputedStyle(el, "::placeholder").color);
    expect(await color()).toBe("rgb(162, 173, 169)");
    await page.emulateMedia({ colorScheme: "light" });
    expect(await color()).toBe("rgb(79, 97, 92)");
  });

  test("changes with the device, without a reload", async ({ page }) => {
    await page.goto("/login");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(230, 235, 229)");
  });
});
