import { expect, test } from "@playwright/test";
import { signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";

// Recurring on the seeded scenario. The seed moves with today's date, so these checks avoid month
// names and month totals, which depend on where the month boundary falls.
test.describe("recurring (the seeded scenario)", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
  });

  test("shows the radar: totals, yearly costs and flags", async ({ page }) => {
    await page.goto("/recurring");
    await expect(page.getByText("$67.49")).toBeVisible();
    await expect(page.getByText("$809.88 a year, quiet streams left out")).toBeVisible();
    const row = (name: string) => page.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
    await expect(row("Spotify")).toContainText("Price up from 11.99");
    await expect(row("Spotify")).toContainText("$149.88 a year");
    await expect(row("Notion")).toContainText("New");
    await expect(row("Iron Gym")).toContainText("Quiet: probably cancelled");
    await expectNoSeriousA11yViolations(page);
  });

  test("keep or review a stream, and it stays chosen", async ({ page }) => {
    await page.goto("/recurring");
    const group = page.getByRole("group", { name: "Spotify: keep or review" });
    await group.getByRole("button", { name: "Review" }).click();
    await expect(group.getByRole("button", { name: "Review" })).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(page.getByRole("group", { name: "Spotify: keep or review" }).getByRole("button", { name: "Review" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  test("name a person-to-person source, and mark a deposit as not income and back", async ({ page }) => {
    await page.goto("/recurring");
    const income = page.getByRole("region", { name: "Income" });
    await income.getByRole("button", { name: "Name this source" }).first().click();
    await income.getByLabel("Name for ZELLE FROM J DOE").fill("Parents");
    await income.getByRole("button", { name: "Save" }).click();
    await expect(income.getByText("Parents", { exact: true }).first()).toBeVisible();
    await expect(income.getByText("ZELLE FROM J DOE")).toHaveCount(0);

    const notIncome = income.getByRole("button", { name: /^Mark Parents on .+ as not income$/ }).first();
    const name = (await notIncome.getAttribute("aria-label"))!.replace(/^Mark | as not income$/g, "");
    await notIncome.click();
    const countAgain = income.getByRole("button", { name: `Count ${name} as income` });
    await expect(countAgain).toBeVisible();
    await countAgain.click();
    await expect(income.getByRole("button", { name: `Mark ${name} as not income` })).toBeVisible();
  });
});
