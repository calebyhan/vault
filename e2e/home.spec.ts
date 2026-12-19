import { expect, test } from "@playwright/test";
import { signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";

// Home on the seeded scenario, moved so its "now" is today: safe to spend is $1,013.58 on any date
// (the finance tests prove the number is time-translation invariant).
test.describe("home (the seeded scenario)", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
  });

  test("leads with safe to spend, the runway, what's coming and the week's pace", async ({ page }) => {
    await page.goto("/home");

    await expect(page.getByText("Tartan Bank needs reconnecting.")).toBeVisible();
    const hero = page.getByRole("button", { name: /^\$1,014 Safe to spend\. Lasts about 45 days\. May be off until every connection is working again\. Show how it adds up$/ });
    await expect(hero).toBeVisible();
    await expect(hero).toContainText("Lasts about 45 days.");
    await expect(hero).toContainText("May be off until every connection is working again.");
    await expect(hero).toContainText("Today");

    const comingUp = page.getByRole("region", { name: "Coming up" });
    for (const label of ["Gold 1004 due", "Spotify", "Mint Mobile", "Notion"]) await expect(comingUp).toContainText(label);
    await expect(page.getByRole("region", { name: "This week’s pace" })).toContainText("spent so far");
    await expectNoSeriousA11yViolations(page);
  });

  test("tapping the number shows how it adds up", async ({ page }) => {
    await page.goto("/home");
    await page.getByRole("button", { name: /Show how it adds up$/ }).click();
    const sheet = page.getByRole("dialog", { name: "How safe to spend adds up" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("listitem").filter({ hasText: "Chase Checking 2210" })).toContainText("1,904.12");
    await expect(sheet.getByRole("listitem").filter({ hasText: "American Express Gold 1004" })).toContainText("\u2212536.15");
    await expect(sheet.getByRole("listitem").filter({ hasText: "Safe to spend" })).toContainText("1,013.58");
    await expectNoSeriousA11yViolations(page);
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();
  });

  test("dismissing an alert removes it from Needs attention for good", async ({ page }) => {
    await page.goto("/home");
    const inbox = page.getByRole("region", { name: "Needs attention" });
    await expect(inbox).toContainText("$310.00 at Skyward Air");
    await inbox.getByRole("button", { name: "Dismiss: $310.00 at Skyward Air" }).click();
    await expect(inbox.getByText("$310.00 at Skyward Air")).toBeHidden();
    await page.reload();
    await expect(page.getByRole("region", { name: "Needs attention" })).toContainText("Campus Bookstore charged $45.99 twice");
    await expect(page.getByText("$310.00 at Skyward Air")).toBeHidden();
  });

  test("an alert opens where it can be acted on", async ({ page }) => {
    await page.goto("/home");
    const inbox = page.getByRole("region", { name: "Needs attention" });

    // Statement due → that card's account sheet, and the URL drops ?account= so Back doesn't reopen it.
    await inbox.getByRole("link", { name: /^Gold 1004: \$486\.20 due Monday/ }).click();
    const sheet = page.getByRole("dialog", { name: "Gold 1004" });
    await expect(sheet).toBeVisible();
    await expect(page).toHaveURL(/\/accounts$/);
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press("Escape");

    // Possible duplicate → Activity on that merchant over the two days: both charges side by side.
    await page.goto("/home");
    await page.getByRole("region", { name: "Needs attention" }).getByRole("link", { name: /^Campus Bookstore charged \$45\.99 twice/ }).click();
    await expect(page).toHaveURL(/merchant=campus\+bookstore/);
    await expect(page.getByRole("button", { name: /^Campus Bookstore\s*,/ })).toHaveCount(2);
    await expect(page.getByText("2 matching transactions")).toBeVisible();
  });
});
