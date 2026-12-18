import { expect, test } from "@playwright/test";
import { signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";

test.describe("accounts tab (the seeded scenario plus a broken connection)", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
  });

  test("shows balances by institution, connection health and the slot meter from the seed", async ({ page }) => {
    await page.goto("/accounts");

    await expect(page.getByRole("heading", { level: 2, name: "Chase" })).toBeVisible();
    await expect(page.getByText("Synced just now").first()).toBeVisible();

    const checking = page.getByRole("listitem").filter({ hasText: "Checking 2210" });
    await expect(checking).toContainText("1,904.12"); // available balance, not current
    await expect(checking).toContainText("Counts toward safe to spend");
    await expect(page.getByRole("listitem").filter({ hasText: "Freedom 7761" })).toContainText("\u221286.40");

    // Net worth: the scenario's $6,776 plus the broken Tartan connection's $236.43 savings.
    const netWorth = page.getByRole("region", { name: "Net worth" });
    await expect(netWorth).toContainText("$7,012");
    await expect(netWorth).toContainText("History starts");
    await expect(netWorth.getByRole("listitem").filter({ hasText: "Owed on cards" })).toContainText("\u2212622.55");
    // A card shows what it owes with pending charges (Amex: 512.75 + 23.40 pending), utilization and statement state.
    const amex = page.getByRole("listitem").filter({ hasText: "Gold 1004" });
    await expect(amex).toContainText("\u2212536.15");
    await expect(amex).toContainText("18% of limit used. $486.20 due");

    await expect(page.getByText("Tartan Bank needs reconnecting.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Reconnect" })).toBeVisible();

    await expect(page.getByText("4 of 10 connections used, 2 held in reserve")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sync now" })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });

  test("linking asks for confirmation with the slot it uses, before Plaid opens", async ({ page }) => {
    await page.goto("/accounts");
    await page.getByRole("button", { name: "Link an institution" }).click();
    const sheet = page.getByRole("dialog", { name: "Link an institution" });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("This uses slot 5 of 10.");
    await expectNoSeriousA11yViolations(page);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(sheet).toBeHidden();
  });
});
