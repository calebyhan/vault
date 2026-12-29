import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./support/auth";
import { expectNoSeriousA11yViolations } from "./support/axe";
import { E2E } from "./support/constants";

// Desktop layout (plan: UI and navigation → Desktop). Everything else runs on a phone; this checks that a
// wide window is used, that columns appear only where they fit, and that the phone keeps its one column.
const PAGES = ["/home", "/activity", "/spending", "/spending/merchant?m=doordash", "/recurring", "/accounts", "/settings"];

/** Each page's first sections that sit level, side by side, when there's room, left one first. */
const COLUMNS = [
  ["/home", "Coming up", "This week’s pace"],
  ["/spending", "Day by day", "Categories"],
  ["/recurring", "Subscriptions and bills", "Income"],
  ["/accounts", "Net worth", "Connection health"],
  ["/spending/merchant?m=doordash", "Total", "Month by month"],
  ["/settings", "Safe to spend and alerts", "Notifications"],
] as const;

async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("main [aria-busy]")).toHaveCount(0);
  await expect(page.locator(".page-shell")).toBeVisible();
}

const box = async (page: Page, name: string) => (await page.getByRole("region", { name, exact: true }).boundingBox())!;
const overflow = (page: Page) => page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth);

test.describe("desktop layout", () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

  test.beforeEach(async ({ context, baseURL }) => {
    await signInAs(context, E2E.allowedUser, baseURL!);
  });

  for (const path of PAGES) {
    test(`${path} fills the window beside the sidebar, and passes axe`, async ({ page }) => {
      await open(page, path);
      const main = (await page.locator("main").boundingBox())!;
      const shell = (await page.locator(".page-shell").boundingBox())!;
      expect(shell.width / main.width).toBeGreaterThan(0.95);
      expect(await overflow(page)).toBe(0);
      await expectNoSeriousA11yViolations(page);
    });
  }

  for (const [path, left, right] of COLUMNS) {
    test(`${path} puts ${left} and ${right} side by side, and stacks them in a narrower window`, async ({ page }) => {
      await open(page, path);
      let [a, b] = [await box(page, left), await box(page, right)];
      expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
      expect(b.y).toBeLessThan(a.y + a.height);

      await page.setViewportSize({ width: 1000, height: 800 });
      [a, b] = [await box(page, left), await box(page, right)];
      expect(b.x).toBe(a.x);
      expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
    });
  }

  test("the ledger puts dates in a gutter and each transaction on one line", async ({ page }) => {
    await open(page, "/activity");
    const day = page.locator("main section").first();
    const heading = (await day.getByRole("heading").boundingBox())!;
    const row = (await day.getByRole("button").first().boundingBox())!;
    expect(row.x).toBeGreaterThanOrEqual(heading.x + heading.width);
    expect(row.height).toBeLessThanOrEqual(48);

    // Even at its narrowest, a row still says which account it was.
    await page.setViewportSize({ width: 1120, height: 800 });
    const cut = await page
      .getByRole("button", { name: /Chase Freedom 7761/ })
      .evaluateAll((rows) => rows.filter((r) => [...r.querySelectorAll(".text-ink-soft.truncate")].some((el) => el.scrollWidth > el.clientWidth)).length);
    expect(cut).toBe(0);
  });

  test("nothing runs off the side just as the columns appear, or on a very wide screen", async ({ page }) => {
    for (const width of [1120, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of PAGES) {
        await open(page, path);
        expect(await overflow(page), `${path} at ${width}`).toBe(0);
      }
    }
  });
});
