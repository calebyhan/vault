import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";

// Activity on the seeded scenario (54 transactions). Every edit here is undone through the app's own
// Undo, which both tests Undo and leaves the seed as the later specs expect it.
test.describe("activity (the seeded scenario)", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
  });

  const rows = (page: Page) => page.getByRole("main").getByRole("listitem").getByRole("button");

  test("lists every transaction by day, 50 at a time, with this month's summary", async ({ page }) => {
    await page.goto("/activity");
    await expect(page.getByText(/^[A-Z][a-z]+: \$[\d,]+\.\d\d spent, \d+ transactions?$/)).toBeVisible();
    await expect(page.getByRole("button", { name: /^DoorDash ?, Food and drink, Amex Gold 1004 ?, 23\.40 ?, Pending$/ })).toBeVisible();
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(rows(page)).toHaveCount(54);
    await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
  });

  test("search, a category filter from the URL, and hiding transfers", async ({ page }) => {
    await page.goto("/activity");
    await page.getByLabel("Search merchants, notes and amounts").fill("door");
    await expect(page).toHaveURL(/q=door/);
    await expect(rows(page).filter({ hasNotText: "DoorDash" })).toHaveCount(0);

    await page.goto("/activity?cat=TRAVEL");
    await expect(page.getByText("$310.00 spent, 1 matching transaction")).toBeVisible();
    await expect(rows(page)).toHaveCount(1);

    await page.goto("/activity?q=autopay");
    await expect(rows(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Transfers: shown" }).click();
    await expect(page).toHaveURL(/transfers=hidden/);
    await expect(page.getByText("No transactions match these filters.")).toBeVisible();
    await page.getByRole("link", { name: "Clear filters" }).first().click();
    await expect(page).toHaveURL(/\/activity$/);
  });

  test("change a category for one charge, then undo", async ({ page }) => {
    await page.goto("/activity");
    await page.getByRole("button", { name: /^DoorDash ?,.*23\.40 ?, Pending$/ }).click();
    const sheet = page.getByRole("dialog", { name: "DoorDash" });
    await expect(sheet.getByLabel("Category")).toHaveValue("FOOD_AND_DRINK");
    await expect(sheet.getByText("From bank data")).toBeVisible();
    await expectNoSeriousA11yViolations(page);

    await sheet.getByLabel("Category").selectOption("GENERAL_MERCHANDISE");
    await expect(sheet.getByText("Changed by you")).toBeVisible();
    await sheet.getByRole("button", { name: "Just this one" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Category changed." })).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(sheet.getByLabel("Category")).toHaveValue("FOOD_AND_DRINK");
    await expect(sheet.getByText("From bank data")).toBeVisible();
  });

  test("a category for every charge from a merchant becomes a rule, and undo removes it", async ({ page }) => {
    await page.goto("/activity?q=chipotle");
    await rows(page).first().click();
    const sheet = page.getByRole("dialog", { name: "Chipotle" });
    await sheet.getByLabel("Category").selectOption("TRAVEL");
    await sheet.getByRole("button", { name: "All Chipotle" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Travel for every Chipotle charge." })).toBeVisible();
    await expect(sheet.getByText("Changed by you")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await sheet.getByRole("button", { name: "Close" }).click();

    // The rule is gone; this charge still has its own override from the first step, so put it back too.
    await page.goto("/activity?q=chipotle&cat=TRAVEL");
    await expect(rows(page)).toHaveCount(1);
    await rows(page).first().click();
    await page.getByRole("dialog", { name: "Chipotle" }).getByLabel("Category").selectOption("FOOD_AND_DRINK");
    await page.goto("/activity?q=chipotle&cat=TRAVEL");
    await expect(page.getByText("No transactions match these filters.")).toBeVisible();
  });

  test("a note saves on blur and is searchable; See all charges filters by merchant", async ({ page }) => {
    await page.goto("/activity?q=skyward");
    await rows(page).first().click();
    const sheet = page.getByRole("dialog", { name: "Skyward Air" });
    await sheet.getByLabel("Note").fill("flight home for break");
    await sheet.getByLabel("Category").focus();
    await expect(page.getByRole("status").filter({ hasText: "Note saved." })).toBeVisible();
    await sheet.getByRole("link", { name: "See all Skyward Air charges" }).click();
    await expect(page).toHaveURL(/merchant=skyward/);

    await page.goto("/activity?q=break");
    await expect(rows(page)).toHaveCount(1);
    await rows(page).first().click();
    const again = page.getByRole("dialog", { name: "Skyward Air" });
    await again.getByLabel("Note").fill("");
    await again.getByLabel("Category").focus();
    await expect(page.getByRole("status").filter({ hasText: "Note saved." })).toBeVisible();
  });

  test("?tx= from an alert opens that charge's sheet, found by its Plaid id; a missing one says so", async ({ page }) => {
    await page.goto("/activity?tx=e2e-flight");
    const sheet = page.getByRole("dialog", { name: "Skyward Air" });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("310.00");
    await expectNoSeriousA11yViolations(page);
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();
    // Closing drops ?tx=, so a reload doesn't open it again.
    await expect(page).toHaveURL(/\/activity$/);

    await page.goto("/activity?tx=e2e-no-such-charge");
    await expect(page.getByRole("status").filter({ hasText: "That charge isn’t in Vault anymore." })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("expect a refund: the row says so, the filter finds it, and stopping puts it back", async ({ page }) => {
    await page.goto("/activity?q=skyward");
    await rows(page).first().click();
    const sheet = page.getByRole("dialog", { name: "Skyward Air" });
    await expect(sheet.getByLabel("Refund")).toHaveValue("");
    await sheet.getByLabel("Refund").selectOption({ label: "Expected within 2 weeks" });
    await expect(page.getByRole("status").filter({ hasText: "Refund expected." })).toBeVisible();
    await expect(sheet.getByText("You’ll get a nudge if nothing arrives by then.")).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await sheet.getByRole("button", { name: "Close" }).click();

    await page.goto("/activity?flags=refund");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText(/Refund by [A-Z][a-z]{2} \d/);

    await rows(page).first().click();
    await sheet.getByLabel("Refund").selectOption({ label: "Not expecting one" });
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(sheet.getByLabel("Refund")).toHaveValue("by");
    await sheet.getByLabel("Refund").selectOption({ label: "Not expecting one" });
    await expect(sheet.getByLabel("Refund")).toHaveValue("");
  });

  test("a refund that already came back settles at once", async ({ page }) => {
    await page.goto("/activity?q=amazon");
    await rows(page).filter({ hasNotText: "+" }).click();
    const sheet = page.getByRole("dialog", { name: "Amazon" });
    await sheet.getByLabel("Refund").selectOption({ label: "Expected within a week" });
    await expect(sheet.getByText(/^\$25\.99 came back [A-Z][a-z]{2} \d+\.$/)).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(sheet.getByLabel("Refund")).toHaveValue("");
  });
});
