import type { SupabaseClient } from "@supabase/supabase-js";
import type { AccountType, FinAccount } from "@/lib/finance/types";
import type { Row } from "./finance";

/** Every account of a live connection, hidden ones included: hiding is about lists, not spending. */
export async function loadAccounts(db: SupabaseClient, userId: string): Promise<FinAccount[]> {
  const { data, error } = await db
    .from("accounts")
    .select("id, item_id, name, display_name, mask, type, subtype, hidden, is_spending_cash, plaid_items!inner(institution_name, status)")
    .eq("user_id", userId)
    .neq("plaid_items.status", "revoked");
  if (error) throw new Error(`Couldn't load accounts: ${error.message}`);
  return ((data ?? []) as Row[]).map((r) => {
    const item = r.plaid_items as { institution_name: string };
    return {
      id: String(r.id),
      itemId: String(r.item_id),
      institution: item.institution_name,
      name: String(r.display_name ?? r.name ?? "Account"),
      mask: (r.mask as string | null) ?? null,
      type: (["depository", "credit", "loan", "investment"].includes(String(r.type)) ? r.type : "other") as AccountType,
      subtype: (r.subtype as string | null) ?? null,
      currentCents: null,
      availableCents: null,
      limitCents: null,
      hidden: Boolean(r.hidden),
      isSpendingCash: Boolean(r.is_spending_cash),
    };
  });
}
