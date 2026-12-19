import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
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

  const admin = () => createClient(E2E.supabaseUrl, E2E.secretKey, { auth: { persistSession: false } });
  const accountId = async (name: string) =>
    (await admin().from("accounts").select("id").eq("user_id", E2E.allowedUser.id).eq("name", name).single()).data!.id as string;
  const openSheet = async (page: Page, row: string) => {
    await page.getByRole("button", { name: new RegExp(`^${row}`) }).click();
    const sheet = page.getByRole("dialog", { name: row });
    await expect(sheet).toBeVisible();
    return sheet;
  };

  test("tapping an account opens its sheet: details, its switches and a link to its transactions", async ({ page }) => {
    await page.goto("/accounts");
    const sheet = await openSheet(page, "Checking 2210");
    await expect(sheet.getByLabel("Name")).toHaveAttribute("placeholder", "Checking");
    await expect(sheet.getByRole("definition").filter({ hasText: "2210" })).toBeVisible();
    await expect(sheet.getByLabel("Counts toward safe to spend")).toBeChecked();
    await expect(sheet.getByLabel("Hide this account")).not.toBeChecked();
    await expect(sheet.getByRole("link", { name: "See transactions" })).toHaveAttribute("href", `/activity?account=${await accountId("Checking")}`);
    // Under 30 days of snapshots: no chart at all.
    await expect(sheet.getByRole("region", { name: "Balance history" })).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
  });

  test("rename an account, then clear the name to go back to the bank's", async ({ page }) => {
    await page.goto("/accounts");
    let sheet = await openSheet(page, "Checking 2210");
    await sheet.getByLabel("Name").fill("Everyday");
    await sheet.getByRole("button", { name: "Save" }).click();
    // The open sheet takes the new name as soon as the rename lands.
    await expect(page.getByRole("dialog", { name: "Everyday 2210" }).getByRole("status")).toHaveText("Renamed.");
    await page.reload();
    sheet = await openSheet(page, "Everyday 2210");
    await sheet.getByLabel("Name").fill("");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("dialog", { name: "Checking 2210" }).getByRole("status")).toHaveText("Renamed.");
    await page.reload();
    await expect(page.getByRole("button", { name: /^Checking 2210/ })).toBeVisible();
  });

  test("hide an account, find it under hidden accounts, and bring it back", async ({ page }) => {
    await page.goto("/accounts");
    let sheet = await openSheet(page, "Savings 5530");
    await sheet.getByLabel("Hide this account").check();
    await expect(sheet.getByRole("status")).toHaveText("Saved.");
    await page.reload();
    await expect(page.getByRole("button", { name: /^Savings 5530/ })).toBeHidden();
    await page.getByText("1 hidden account").click();
    sheet = await openSheet(page, "Savings 5530");
    await sheet.getByLabel("Hide this account").uncheck();
    await expect(sheet.getByRole("status")).toHaveText("Saved.");
    await page.reload();
    await expect(page.getByRole("button", { name: /^Savings 5530/ })).toBeVisible();
  });

  test("a month of snapshots draws the balance history; a brokerage lists its holdings by value", async ({ page }) => {
    const db = admin();
    const checking = await accountId("Checking");
    const brokerage = await accountId("Brokerage");
    const days = Array.from({ length: 35 }, (_, i) => new Date(Date.now() - (i + 2) * 86_400_000).toISOString().slice(0, 10));
    await db.from("balance_snapshots").upsert(
      days.map((d, i) => ({ user_id: E2E.allowedUser.id, account_id: checking, snapshot_date: d, current_balance: 1500 + i * 10, available_balance: 1500 + i * 10 })),
      { onConflict: "account_id,snapshot_date" }
    );
    await db.from("securities").upsert([
      { plaid_security_id: "e2e-sec-vti", ticker: "VTI", name: "Total Market Index", close_price: 292.9, close_price_as_of: "2026-12-16" },
      { plaid_security_id: "e2e-sec-bnd", ticker: "BND", name: "Bond Fund", close_price: 72, close_price_as_of: "2026-12-16" },
    ]);
    await db.from("holdings").upsert([
      { user_id: E2E.allowedUser.id, account_id: brokerage, plaid_security_id: "e2e-sec-bnd", quantity: 10, cost_basis: 750, institution_value: 720 },
      { user_id: E2E.allowedUser.id, account_id: brokerage, plaid_security_id: "e2e-sec-vti", quantity: 3.5, cost_basis: 900, institution_value: 1025.15 },
    ]);
    try {
      await page.goto("/accounts");
      let sheet = await openSheet(page, "Checking 2210");
      await expect(sheet.getByRole("region", { name: "Balance history" })).toContainText("Low $1,500, high $1,840");
      await sheet.getByRole("button", { name: "Close" }).click();

      await expect(page.getByRole("button", { name: /^Brokerage 8812/ })).toContainText("2 holdings");
      sheet = await openSheet(page, "Brokerage 8812");
      const holdings = sheet.getByRole("region", { name: "Holdings" });
      await expect(holdings).toContainText("2 holdings, prices as of Dec 16 close");
      await expect(holdings.getByRole("listitem").first()).toContainText("Total Market Index");
      await expect(holdings.getByRole("listitem").first()).toContainText("Up $125.15 (13.9%)");
      await expect(holdings.getByRole("listitem").nth(1)).toContainText("Down $30.00 (4%)");
      await expectNoSeriousA11yViolations(page);
    } finally {
      await db.from("holdings").delete().eq("account_id", brokerage);
      await db.from("securities").delete().in("plaid_security_id", ["e2e-sec-vti", "e2e-sec-bnd"]);
      await db.from("balance_snapshots").delete().eq("account_id", checking).in("snapshot_date", days);
    }
  });

  test("shows when a bank's access ends, with Renew", async ({ page }) => {
    await page.goto("/accounts");
    const health = page.getByRole("region", { name: "Connection health" });
    await expect(health).toContainText(/American Express access ends \w+ \d+\. Renew it to keep syncing\./);
    await expect(health.getByRole("button", { name: "Renew" })).toBeVisible();
  });
});
