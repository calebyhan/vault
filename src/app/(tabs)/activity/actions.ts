"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { categoryLabel, PFC_PRIMARIES, sourceLabel } from "@/lib/activity/categories";
import { parseActivityParams } from "@/lib/activity/params";
import { similarMerchants } from "@/lib/finance/similarity-matcher";
import { toCents } from "@/lib/finance/money";
import { getActivityPage, merchantKeys, type ActivityPage } from "@/lib/queries/activity";
import { getSession } from "@/lib/supabase/server";

// Activity edits (plan: Transaction sheet). Every action checks the session first (server actions
// are reachable by POST), and writes only what the database grants the user: the four edit columns
// on transactions, and merchant_rules. RLS keeps every row my own.

type Ok = { ok: boolean };
const TxId = z.string().uuid();
const Category = z.enum(PFC_PRIMARIES as [string, ...string[]]);

function changed(error: { code?: string; message: string } | null, what: string): Ok {
  if (error) {
    console.error(`[activity] ${what} failed`, { code: error.code, message: error.message });
    return { ok: false };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function loadMore(params: Record<string, string>, cursor: string): Promise<ActivityPage | null> {
  const { supabase, user } = await getSession();
  if (!user || !/^\d{4}-\d{2}-\d{2}$/.test(cursor)) return null;
  return getActivityPage(supabase, user.id, parseActivityParams(params), cursor, new Date());
}

export type TxDetail = {
  id: string;
  merchant: string;
  merchantKey: string | null;
  bankDescription: string | null;
  amountCents: number;
  date: string;
  authorizedDate: string | null;
  pending: boolean;
  account: string;
  category: string | null;
  categoryName: string;
  categorySource: string;
  note: string;
  spendingOverride: boolean | null;
  incomeOverride: boolean | null;
};

export async function getTransaction(id: string): Promise<TxDetail | null> {
  const { supabase, user } = await getSession();
  if (!user || !TxId.safeParse(id).success) return null;
  const { data, error } = await supabase
    .from("v_transactions")
    .select(
      "id, merchant_name, merchant_key, name, amount, date, authorized_date, pending, effective_category, category_source, note, spending_override, income_override, accounts!inner(name, display_name, mask, plaid_items!inner(institution_name))"
    )
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  const account = data.accounts as unknown as { name: string; display_name: string | null; mask: string | null; plaid_items: { institution_name: string } };
  return {
    id: String(data.id),
    merchant: String(data.merchant_name ?? data.name ?? "Unknown"),
    merchantKey: (data.merchant_key as string | null) ?? null,
    bankDescription: (data.name as string | null) ?? null,
    amountCents: toCents(data.amount as number) ?? 0,
    date: String(data.date),
    authorizedDate: (data.authorized_date as string | null) ?? null,
    pending: Boolean(data.pending),
    account: [account.plaid_items.institution_name, account.display_name ?? account.name, account.mask].filter(Boolean).join(" "),
    category: (data.effective_category as string | null) ?? null,
    categoryName: categoryLabel((data.effective_category as string | null) ?? null),
    categorySource: sourceLabel(String(data.category_source ?? "bank")),
    note: String(data.note ?? ""),
    spendingOverride: (data.spending_override as boolean | null) ?? null,
    incomeOverride: (data.income_override as boolean | null) ?? null,
  };
}

/** Just this one: transactions.category_override (null puts the bank's or a rule's category back). */
export async function setCategory(id: string, category: string | null): Promise<Ok> {
  const { supabase, user } = await getSession();
  if (!user || !TxId.safeParse(id).success || (category !== null && !Category.safeParse(category).success)) return { ok: false };
  const { error } = await supabase.from("transactions").update({ category_override: category }).eq("id", id);
  return changed(error, "category");
}

export async function setNote(id: string, note: string): Promise<Ok> {
  const { supabase, user } = await getSession();
  if (!user || !TxId.safeParse(id).success || note.length > 500) return { ok: false };
  const { error } = await supabase.from("transactions").update({ note: note.trim() === "" ? null : note.trim() }).eq("id", id);
  return changed(error, "note");
}

/** Counts as spending / income: null lets isSpending and isIncome decide again. */
export async function setCountsAs(id: string, field: "spending" | "income", value: boolean | null): Promise<Ok> {
  const { supabase, user } = await getSession();
  if (!user || !TxId.safeParse(id).success || !["spending", "income"].includes(field)) return { ok: false };
  const column = field === "spending" ? "spending_override" : "income_override";
  const { error } = await supabase.from("transactions").update({ [column]: value }).eq("id", id);
  return changed(error, "counts as");
}

export type RuleSnapshot = { merchantKey: string; category: string | null };

const Keys = z.array(z.string().min(1).max(100)).min(1).max(10);

/** "All DoorDash": a merchant rule per key. Returns what was there before, so Undo can put it back. */
export async function applyRule(keys: string[], category: string): Promise<{ ok: boolean; previous: RuleSnapshot[] }> {
  const { supabase, user } = await getSession();
  if (!user || !Keys.safeParse(keys).success || !Category.safeParse(category).success) return { ok: false, previous: [] };
  const { data: before, error: readError } = await supabase.from("merchant_rules").select("merchant_key, category").in("merchant_key", keys);
  if (readError) return { ok: false, previous: [] };
  const had = new Map((before ?? []).map((r) => [String(r.merchant_key), String(r.category)]));
  const { error } = await supabase
    .from("merchant_rules")
    .upsert(keys.map((k) => ({ user_id: user.id, merchant_key: k, category })), { onConflict: "user_id,merchant_key" });
  return { ...changed(error, "rule"), previous: keys.map((k) => ({ merchantKey: k, category: had.get(k) ?? null })) };
}

/** Undo for applyRule: put each key's rule back as it was (or remove it). */
export async function restoreRules(previous: RuleSnapshot[]): Promise<Ok> {
  const { supabase, user } = await getSession();
  const parsed = z.array(z.object({ merchantKey: z.string().min(1).max(100), category: Category.nullable() })).max(10).safeParse(previous);
  if (!user || !parsed.success) return { ok: false };
  const remove = parsed.data.filter((p) => p.category === null).map((p) => p.merchantKey);
  const restore = parsed.data.filter((p) => p.category !== null);
  if (remove.length) {
    const { error } = await supabase.from("merchant_rules").delete().in("merchant_key", remove);
    if (error) return changed(error, "rule undo");
  }
  if (restore.length) {
    const { error } = await supabase
      .from("merchant_rules")
      .upsert(restore.map((p) => ({ user_id: user.id, merchant_key: p.merchantKey, category: p.category })), { onConflict: "user_id,merchant_key" });
    if (error) return changed(error, "rule undo");
  }
  return changed(null, "rule undo");
}

/** v1's Jaro-Winkler matcher: other merchants that are probably the same one ("DD DOORDASH"). */
export async function similarTo(merchantKey: string): Promise<string[]> {
  const { supabase, user } = await getSession();
  if (!user || !z.string().min(1).max(100).safeParse(merchantKey).success) return [];
  return similarMerchants(merchantKey, await merchantKeys(supabase, user.id), { limit: 5 });
}
