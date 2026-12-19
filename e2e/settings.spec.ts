import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";

// Settings change what Home shows. The scenario's safe to spend is $1,013.58 with a $200 buffer.
test.describe("settings (the seeded scenario)", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
  });

  const hero = (page: Page) => page.getByRole("button", { name: /Show how it adds up$/ });

  async function saveBuffer(page: Page, value: string) {
    await page.goto("/settings");
    await page.getByLabel("Buffer").fill(value);
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  }

  test("the buffer and spending-cash accounts change safe to spend on Home", async ({ page }) => {
    await page.goto("/settings");
    const cash = page.getByRole("group", { name: "Counts toward safe to spend" });
    await expect(cash.getByLabel("Chase Checking 2210")).toBeChecked();
    await expect(cash.getByLabel("Chase Savings 5530")).not.toBeChecked();
    await expectNoSeriousA11yViolations(page);

    await saveBuffer(page, "300");
    await page.goto("/home");
    await expect(hero(page)).toContainText("$914");

    await page.goto("/settings");
    await page.getByRole("group", { name: "Counts toward safe to spend" }).getByLabel("Chase Savings 5530").check();
    await page.goto("/home");
    await expect(hero(page)).toContainText("$1,150");

    // Put things back for the specs that follow.
    await page.goto("/settings");
    await page.getByRole("group", { name: "Counts toward safe to spend" }).getByLabel("Chase Savings 5530").uncheck();
    await saveBuffer(page, "200");
    await page.goto("/home");
    await expect(hero(page)).toContainText("$1,014");
  });

  test("a bad value says what's wrong and saves nothing", async ({ page }) => {
    await page.goto("/settings");
    await page.getByLabel("Buffer").fill("-5");
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Enter an amount of $0 or more.")).toBeVisible();
    await expect(page.getByLabel("Buffer")).toHaveAttribute("aria-invalid", "true");
    await page.goto("/home");
    await expect(hero(page)).toContainText("$1,014");
  });

  test("an alert type's push switch stays off after a reload", async ({ page }) => {
    await page.goto("/settings");
    const alerts = page.getByRole("group", { name: "Push me about" });
    await alerts.getByLabel("Large charge").uncheck();
    await expect(alerts.getByLabel("Large charge")).not.toBeChecked();
    await page.waitForLoadState("networkidle");
    await page.reload();
    await expect(page.getByRole("group", { name: "Push me about" }).getByLabel("Large charge")).not.toBeChecked();
    await page.getByRole("group", { name: "Push me about" }).getByLabel("Large charge").check();
  });
});
