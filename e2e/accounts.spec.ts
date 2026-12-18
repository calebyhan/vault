import { expect, test } from "@playwright/test";
import { signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";

test.describe("accounts tab (seeded synthetic connections)", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
  });

  test("shows balances by institution, connection health and the slot meter from the seed", async ({ page }) => {
    await page.goto("/accounts");

    await expect(page.getByRole("heading", { level: 2, name: "First Platypus Bank" })).toBeVisible();
    await expect(page.getByText("Synced just now")).toBeVisible();

    const checking = page.getByRole("listitem").filter({ hasText: "Plaid Checking 2210" });
    await expect(checking).toContainText("1,904.12"); // available balance, not current
    await expect(checking).toContainText("Counts toward safe to spend");
    await expect(page.getByRole("listitem").filter({ hasText: "Plaid Credit Card 7761" })).toContainText("\u221286.40");

    await expect(page.getByText("Tartan Bank needs reconnecting.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Reconnect" })).toBeVisible();

    await expect(page.getByText("2 of 10 connections used, 2 held in reserve")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sync now" })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });

  test("linking asks for confirmation with the slot it uses, before Plaid opens", async ({ page }) => {
    await page.goto("/accounts");
    await page.getByRole("button", { name: "Link an institution" }).click();
    const sheet = page.getByRole("dialog", { name: "Link an institution" });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("This uses slot 3 of 10.");
    await expectNoSeriousA11yViolations(page);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(sheet).toBeHidden();
  });
});
