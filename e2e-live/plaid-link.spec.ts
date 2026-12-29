import { createClient } from "@supabase/supabase-js";
import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { PlaidClient, PlaidEnvironment } from "plaid";
import { decryptToken, fromPgBytea } from "../src/lib/crypto/token";
import { signInAs } from "../e2e/support/auth";
import { E2E } from "../e2e/support/constants";

// Gate A through the real UI and live Plaid Sandbox: link, duplicate refusal, reset_login →
// needs repair → Reconnect in update mode, with the slot count unchanged throughout.
// global-setup seeds the scenario (Chase, American Express, Fidelity) and Tartan Bank, so this links First Gingham (ins_109509).

const INSTITUTION = "First Gingham Credit Union";

function plaid() {
  const clientId = process.env.PLAID_CLIENT_ID;
  const secret = process.env.PLAID_SANDBOX_SECRET;
  if (!clientId || !secret) throw new Error("Put the Sandbox keys in .env.local (playwright.live.config.ts loads it).");
  return new PlaidClient({ environment: PlaidEnvironment.Sandbox, clientId, secret, version: "2020-09-14" });
}

const admin = () => createClient(E2E.supabaseUrl, E2E.secretKey, { auth: { persistSession: false } });

/**
 * Drives Plaid Link (new link or update mode) to success, whatever order its screens come in.
 * Labels are Link's own as of Dec 2026; "Share data" is the Trial plan's disclosure screen.
 */
async function completeLink(page: Page, search?: string) {
  const frame: FrameLocator = page.frameLocator('iframe[id^="plaid-link-iframe"]');
  const steps: [string, () => Promise<void>][] = [
    ["Continue without phone number", () => frame.getByRole("button", { name: "Continue without phone number" }).click()],
    [
      "search",
      async () => {
        await frame.getByRole("combobox", { name: "Search" }).fill(search ?? INSTITUTION);
        await frame.getByRole("option", { name: new RegExp(INSTITUTION) }).first().click();
      },
    ],
    [
      "credentials",
      async () => {
        await frame.getByRole("textbox", { name: "Username" }).fill("user_good");
        await frame.getByRole("textbox", { name: "Password" }).fill("pass_good");
        await frame.getByRole("button", { name: "Submit" }).click();
      },
    ],
    [
      // Update mode: the username is prefilled, only the password is asked for.
      "password only",
      async () => {
        await frame.getByRole("textbox", { name: "Password" }).fill("pass_good");
        await frame.getByRole("button", { name: "Submit" }).click();
      },
    ],
    ["Continue", () => frame.getByRole("button", { name: "Continue", exact: true }).click()],
    ["Share data", () => frame.getByRole("button", { name: "Share data" }).click()],
  ];
  const visible: Record<string, () => Promise<boolean>> = {
    "Continue without phone number": () => frame.getByRole("button", { name: "Continue without phone number" }).isVisible(),
    search: () => frame.getByRole("combobox", { name: "Search" }).isVisible(),
    credentials: () => frame.getByRole("textbox", { name: "Username" }).isVisible(),
    "password only": () => frame.getByRole("heading", { name: "Enter your password" }).isVisible(),
    Continue: () => frame.getByRole("button", { name: "Continue", exact: true }).isEnabled().catch(() => false),
    "Share data": () => frame.getByRole("button", { name: "Share data" }).isVisible(),
  };

  // Link's iframe is in the DOM (hidden) before it opens; wait for it to show, then drive it until it closes.
  const iframe = page.locator('iframe[id^="plaid-link-iframe"]').first();
  await expect(iframe).toBeVisible({ timeout: 30_000 });
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (!(await iframe.isVisible())) return;
    let acted = false;
    for (const [name, act] of steps) {
      if (await visible[name]().catch(() => false)) {
        // A screen can change under us (Link animates between steps); just look again.
        await act().catch((err: Error) => console.log(`  Link step "${name}" retried: ${err.message.split("\n")[0]}`));
        acted = true;
        await page.waitForTimeout(1500);
        break;
      }
    }
    if (!acted) await page.waitForTimeout(1000);
  }
  const screen = await frame.locator("body").ariaSnapshot().catch(() => "(unreadable)");
  throw new Error(`Plaid Link didn't finish within 2 minutes; stuck on:\n${screen.slice(0, 2000)}`);
}

async function gingham() {
  const { data, error } = await admin()
    .from("plaid_items")
    .select("id, plaid_item_id, access_token_enc, status, error_code, last_synced_at")
    .eq("user_id", E2E.allowedUser.id)
    .eq("institution_id", "ins_109509");
  if (error) throw error;
  return data ?? [];
}

async function itemCount() {
  const { count, error } = await admin().from("plaid_items").select("id", { count: "exact", head: true }).eq("user_id", E2E.allowedUser.id);
  if (error) throw error;
  return count;
}

test("link, refuse a duplicate, reset_login → needs repair → Reconnect in update mode, slots unchanged (Gate A)", async ({
  page,
  context,
  baseURL,
}) => {
  await signInAs(context, E2E.allowedUser, baseURL!);
  await page.goto("/accounts");
  await expect(page.getByText("4 of 10 connections used, 2 held in reserve")).toBeVisible();

  // 1. Link through the real Plaid Link.
  await page.getByRole("button", { name: "Link an institution" }).click();
  await page.getByRole("button", { name: "A bank or credit card" }).click();
  await completeLink(page);
  await expect(page.getByRole("heading", { level: 2, name: INSTITUTION })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("5 of 10 connections used, 2 held in reserve")).toBeVisible();
  const [item] = await gingham();
  expect(item.status).toBe("ok");
  const sealed = fromPgBytea(String(item.access_token_enc));
  expect(sealed.toString("latin1")).not.toContain("access-sandbox");

  // 2. Linking the same institution again is refused, and no Item is stored.
  await page.getByRole("button", { name: "Link an institution" }).click();
  await page.getByRole("button", { name: "A bank or credit card" }).click();
  await completeLink(page);
  await expect(page.getByText(`${INSTITUTION} is already linked`)).toBeVisible({ timeout: 30_000 });
  expect(await gingham()).toHaveLength(1);
  expect(await itemCount()).toBe(5);

  // The sync status line says the same words, so look in the banner.
  const broken = page.getByRole("region", { name: "Connection health" }).getByText(`${INSTITUTION} needs reconnecting.`);

  // 3. reset_login on the stored (decrypted) token, then Sync now finds the broken login.
  const key = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY ?? "", "base64");
  const accessToken = decryptToken(sealed, key, item.plaid_item_id);
  const client = plaid();
  await client.sandbox.resetItemLogin({ access_token: accessToken });
  await page.reload();
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(broken).toBeVisible({ timeout: 60_000 });
  expect((await gingham())[0]).toMatchObject({ status: "needs_repair", error_code: "ITEM_LOGIN_REQUIRED" });
  const { data: alerts } = await admin()
    .from("alerts")
    .select("type, dedupe_key, pushed_at")
    .eq("user_id", E2E.allowedUser.id)
    .eq("type", "connection_broken");
  expect(alerts?.filter((a) => a.dedupe_key.includes(item.id))).toHaveLength(1);

  // 4. Reconnect in update mode fixes it without a new Item or slot.
  const repairedAt = Date.now();
  const banner = broken.locator("..");
  await banner.getByRole("button", { name: "Reconnect" }).click();
  await completeLink(page);
  await expect(broken).toBeHidden({ timeout: 30_000 });
  expect((await gingham())[0]).toMatchObject({ id: item.id, status: "ok", error_code: null });
  expect(await itemCount()).toBe(5);
  await expect(page.getByText("5 of 10 connections used, 2 held in reserve")).toBeVisible();
  await client.accounts.get({ access_token: accessToken }); // the same token works again
  // The repaired route syncs in the background; it finishes cleanly with the same Item.
  await expect
    .poll(async () => Date.parse((await gingham())[0].last_synced_at ?? "") || 0, { timeout: 60_000 })
    .toBeGreaterThan(repairedAt);
  expect((await gingham())[0]).toMatchObject({ status: "ok", error_code: null });

  // Plaid Sandbox hygiene.
  await client.item.remove({ access_token: accessToken });
});
