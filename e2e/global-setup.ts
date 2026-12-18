import { createClient, type SupabaseClient } from "@supabase/supabase-js";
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

// Synthetic connections for the owner (Rule zero: no real data). The token is a placeholder
// that is never decrypted: E2E never calls Plaid.
async function seedConnections(admin: SupabaseClient) {
  const userId = E2E.allowedUser.id;
  const must = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`E2E seed (${what}) failed: ${error.message}`);
  };
  const { data: items, error: itemError } = await admin
    .from("plaid_items")
    .insert([
      {
        user_id: userId,
        plaid_item_id: "e2e-item-platypus",
        institution_id: "ins_109508",
        institution_name: "First Platypus Bank",
        access_token_enc: "\\x00",
        products: ["transactions", "liabilities"],
        historical_update_complete: true,
        last_synced_at: new Date().toISOString(),
      },
      {
        user_id: userId,
        plaid_item_id: "e2e-item-gingham",
        institution_id: "ins_109511",
        institution_name: "Tartan Bank",
        access_token_enc: "\\x00",
        products: ["transactions", "liabilities"],
        status: "needs_repair",
        error_code: "ITEM_LOGIN_REQUIRED",
        historical_update_complete: true,
      },
    ], { defaultToNull: false })
    .select("id, plaid_item_id");
  must("items", itemError);
  const platypus = items!.find((i) => i.plaid_item_id === "e2e-item-platypus")!.id;
  const tartan = items!.find((i) => i.plaid_item_id === "e2e-item-gingham")!.id;
  must(
    "accounts",
    (
      await admin.from("accounts").insert([
        { user_id: userId, item_id: platypus, plaid_account_id: "e2e-checking", name: "Plaid Checking", mask: "2210", type: "depository", subtype: "checking", current_balance: 1954.12, available_balance: 1904.12, is_spending_cash: true },
        { user_id: userId, item_id: platypus, plaid_account_id: "e2e-card", name: "Plaid Credit Card", mask: "7761", type: "credit", subtype: "credit card", current_balance: 86.4, credit_limit: 3000 },
        { user_id: userId, item_id: tartan, plaid_account_id: "e2e-savings", name: "Tartan Savings", mask: "5530", type: "depository", subtype: "savings", current_balance: 236.43 },
      ], { defaultToNull: false })
    ).error
  );
}
