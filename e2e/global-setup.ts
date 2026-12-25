import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { dateKeyDayDiff, zonedDateKey } from "../src/lib/time-zone";
import { collegeStudent, IDS, SCENARIO_NOW, shiftScenario } from "../src/test/scenario";
import { seedScenario } from "../src/test/seed-scenario";
import { E2E } from "./support/constants";

// Creates the two local test users with fixed ids, so ALLOWED_USER_ID is known up front.
export default async function globalSetup() {
  const admin = createClient(E2E.supabaseUrl, E2E.secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  for (const user of [E2E.allowedUser, E2E.otherUser]) {
    await admin.auth.admin.deleteUser(user.id).catch(() => undefined);
    const { error } = await admin.auth.admin.createUser({
      id: user.id,
      email: user.email,
      password: user.password,
      email_confirm: true,
    });
    if (error && !/already/i.test(error.message)) {
      throw new Error(`Could not create E2E user ${user.email}: ${error.message}`);
    }
  }

  await seedConnections(admin);
}

// Synthetic data for the owner (Rule zero: no real data): the "college student's two months"
// scenario every test layer shares, moved so its "now" is today, plus one broken connection and
// three alerts. Tokens are placeholders that are never decrypted: E2E never calls Plaid.
async function seedConnections(admin: SupabaseClient) {
  const userId = E2E.allowedUser.id;
  const must = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`E2E seed (${what}) failed: ${error.message}`);
  };
  const days = dateKeyDayDiff(zonedDateKey(SCENARIO_NOW, "America/New_York"), zonedDateKey(new Date(), "America/New_York"));
  const scenario = shiftScenario(collegeStudent(), days);
  await seedScenario(admin, userId, { ...scenario, now: new Date() }, { itemPrefix: "e2e" });

  const { data: tartan, error: itemError } = await admin
    .from("plaid_items")
    .insert(
      {
        user_id: userId,
        plaid_item_id: "e2e-item-tartan",
        institution_id: "ins_109511",
        institution_name: "Tartan Bank",
        access_token_enc: "\\x00",
        products: ["transactions", "liabilities"],
        status: "needs_repair",
        error_code: "ITEM_LOGIN_REQUIRED",
        historical_update_complete: true,
      },
      { defaultToNull: false }
    )
    .select("id")
    .single();
  must("broken item", itemError);
  must(
    "broken item account",
    (
      await admin
        .from("accounts")
        .insert({ user_id: userId, item_id: tartan!.id, plaid_account_id: "e2e-tartan-savings", name: "Tartan Savings", mask: "5531", type: "depository", subtype: "savings", current_balance: 236.43 })
    ).error
  );
  // American Express's access ends in 10 days: inside the 14-day banner, outside the 7-day push (M5).
  must(
    "consent expiry",
    (
      await admin
        .from("plaid_items")
        .update({ consent_expires_at: new Date(Date.now() + 10 * 86_400_000).toISOString() })
        .eq("plaid_item_id", "e2e-item-amex")
    ).error
  );

  // Payloads as findAlerts writes them, so each row links where it can be acted on (alertHref).
  const { data: amex, error: amexError } = await admin.from("accounts").select("id").eq("plaid_account_id", "e2e-acct-amex").single();
  must("amex account", amexError);
  // Keyed as the notifications tick keys it, so a tick run by the cron spec doesn't add a second one.
  const amexDue = scenario.liabilities.find((l) => l.accountId === IDS.amex)!.nextPaymentDueDate;
  const dateOf = (id: string) => scenario.txs.find((t) => t.id === id)!.date;
  must(
    "alerts",
    (
      await admin.from("alerts").insert([
        {
          user_id: userId,
          type: "large_charge",
          dedupe_key: "e2e-flight",
          payload: { title: "$310.00 at Skyward Air", body: "On Gold 1004, Wednesday.", transactionId: "e2e-flight" },
        },
        {
          user_id: userId,
          type: "possible_duplicate",
          dedupe_key: "e2e-books-1:e2e-books-2",
          payload: {
            title: "Campus Bookstore charged $45.99 twice",
            body: "Worth a look.",
            transactionIds: ["e2e-books-1", "e2e-books-2"],
            merchantKey: "campus bookstore",
            from: dateOf("books-1"),
            to: dateOf("books-2"),
          },
        },
        {
          user_id: userId,
          type: "statement_due",
          dedupe_key: `${amex!.id}:${amexDue}`,
          payload: { title: "Gold 1004: $486.20 due Monday", body: "No payment has posted since the statement.", accountId: amex!.id },
        },
      ])
    ).error
  );
}
