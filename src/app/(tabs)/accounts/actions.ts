"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/supabase/server";

// The account sheet's edits (plan: Account sheet). RLS and the column grants limit these to my own
// accounts' display_name and hidden; the session is checked first because server actions can be
// POSTed from anywhere the page is reachable.

const AccountId = z.string().uuid();
const DisplayName = z.string().trim().max(60);

/** Rename an account; an empty name goes back to the bank's. */
export async function setDisplayName(accountId: string, name: string): Promise<{ ok: boolean }> {
  const { supabase, user } = await getSession();
  if (!user) return { ok: false };
  const id = AccountId.safeParse(accountId);
  const parsed = DisplayName.safeParse(name);
  if (!id.success || !parsed.success) return { ok: false };
  const { data, error } = await supabase
    .from("accounts")
    .update({ display_name: parsed.data === "" ? null : parsed.data })
    .eq("id", id.data)
    .select("id");
  if (error || (data?.length ?? 0) === 0) return { ok: false };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Hide an account everywhere it's listed; net worth leaves it out too. */
export async function setHidden(accountId: string, hidden: boolean): Promise<{ ok: boolean }> {
  const { supabase, user } = await getSession();
  if (!user) return { ok: false };
  const id = AccountId.safeParse(accountId);
  if (!id.success) return { ok: false };
  const { data, error } = await supabase.from("accounts").update({ hidden }).eq("id", id.data).select("id");
  if (error || (data?.length ?? 0) === 0) return { ok: false };
  revalidatePath("/", "layout");
  return { ok: true };
}
