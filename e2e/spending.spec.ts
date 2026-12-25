import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";

// Spending on the seeded scenario. The seed moves with today's date, so these checks use last month,
// which always has weeks of charges, and compare the app with itself rather than with fixed totals.
test.describe("spending (the seeded scenario)", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
  });

  async function lastMonth(page: Page) {
    await page.goto("/spending");
    await page.getByRole("navigation", { name: "Month" }).getByRole("link").first().click();
    await expect(page).toHaveURL(/\/spending\?month=\d{4}-\d\d$/);
  }

  test("shows a month: its total, categories with groceries apart, merchants and the trend", async ({ page }) => {
    await lastMonth(page);
    await expect(page.getByRole("main")).toContainText("Comparisons start after two full months of history.");
    const categories = page.getByRole("region", { name: "Categories" });
    await expect(categories.getByRole("link", { name: /^Groceries/ })).toBeVisible();
    await expect(categories.getByRole("link", { name: /^Restaurants and other food/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Top merchants" }).getByRole("link", { name: /^DoorDash/ })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });

  test("a category opens exactly the charges it adds up", async ({ page }) => {
    await lastMonth(page);
    const groceries = page.getByRole("region", { name: "Categories" }).getByRole("link", { name: /^Groceries/ });
    const amount = /[\d,]+\.\d\d/.exec(await groceries.innerText())![0];
    await groceries.click();
    await expect(page).toHaveURL(/\/activity\?cat=GROCERIES&range=custom&from=/);
    await expect(page.getByText(new RegExp(`^\\$${amount.replace(".", "\\.")} spent, \\d matching transactions?$`))).toBeVisible();
    await expect(page.getByLabel("Categories: Groceries")).toBeVisible();
  });

  test("the charts read out any point from the keyboard, and have a table", async ({ page }) => {
    await lastMonth(page);
    const days = page.getByRole("region", { name: "Day by day" });
    const slider = days.getByRole("slider");
    await slider.focus();
    await page.keyboard.press("Home");
    await expect(slider).toHaveAttribute("aria-valuetext", /^By [A-Z][a-z]{2} 1: \$/);
    await expect(days.getByText(/^By [A-Z][a-z]{2} 1: \$/)).toBeVisible();
    // A tap or hover anywhere over the plot picks the nearest day, too.
    const plot = (await slider.boundingBox())!;
    await page.mouse.move(plot.x + plot.width * 0.5, plot.y + 20);
    await expect(days.getByText(/^By [A-Z][a-z]{2} 1[4-7]: \$/)).toBeVisible();
    await days.getByText("Show as a table").click();
    expect(await days.getByRole("row").count()).toBeGreaterThan(28);

    const trend = page.getByRole("region", { name: "Month by month" });
    await expect(trend.getByText(/ spent, \$[\d,]+ came in/)).toBeVisible();
    await trend.getByLabel("Category").selectOption({ label: "Groceries" });
    await expect(trend.getByText(/ came in/)).toHaveCount(0);
    await trend.getByRole("slider").focus();
    await page.keyboard.press("End");
    await trend.getByRole("link", { name: /^See / }).click();
    await expect(page.getByRole("navigation", { name: "Month" }).getByRole("link")).toHaveCount(1);
  });

  test("a merchant's page adds up its history and leads to its charges", async ({ page }) => {
    await lastMonth(page);
    await page.getByRole("region", { name: "Top merchants" }).getByRole("link", { name: /^DoorDash/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "DoorDash" })).toBeVisible();
    // 16 weekly charges and two this week.
    await expect(page.getByRole("definition").first()).toHaveText("18");
    await expectNoSeriousA11yViolations(page);
    await page.getByRole("link", { name: "See all charges" }).click();
    await expect(page.getByText("$384.00 spent, 18 matching transactions")).toBeVisible();

    await page.goto("/spending/merchant?m=nobody");
    await expect(page.getByText("Nothing spent there.")).toBeVisible();
  });
});
