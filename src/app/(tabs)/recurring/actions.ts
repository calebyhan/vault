"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/supabase/server";

// Recurring tab edits. Each re-checks the session (server actions are reachable by POST) and writes
// only the columns the database grants the user: recurring_streams.user_status,
// transactions.income_override and counterparty_aliases. RLS keeps every write to my own rows.

type Result = { ok: boolean };

async function session() {
  const { supabase, user } = await getSession();
  return user ? { supabase, user } : null;
}

function done(error: { code?: string; message: string } | null, what: string): Result {
  if (error) {
    console.error(`[recurring] ${what} failed`, { code: error.code, message: error.message });
    return { ok: false };
  }
  revalidatePath("/recurring");
  revalidatePath("/home");
  return { ok: true };
}

const StreamStatus = z.object({ streamId: z.string().uuid(), status: z.enum(["keep", "review"]).nullable() });

export async function setStreamStatus(streamId: string, status: "keep" | "review" | null): Promise<Result> {
  const s = await session();
  if (!s) return { ok: false };
  const input = StreamStatus.safeParse({ streamId, status });
  if (!input.success) return { ok: false };
  const { error } = await s.supabase.from("recurring_streams").update({ user_status: input.data.status }).eq("id", input.data.streamId);
  return done(error, "stream status");
}

const IncomeOverride = z.object({ txId: z.string().min(1).max(200), counts: z.boolean().nullable() });

/** counts: false = "not income", null = let isIncome decide again. Ids are Plaid ids (db ids for imported rows). */
export async function setIncomeOverride(txId: string, counts: boolean | null): Promise<Result> {
  const s = await session();
  if (!s) return { ok: false };
  const input = IncomeOverride.safeParse({ txId, counts });
  if (!input.success) return { ok: false };
  const byPlaid = await s.supabase
    .from("transactions")
    .update({ income_override: input.data.counts })
    .eq("plaid_transaction_id", input.data.txId)
    .select("id");
  if (byPlaid.error || (byPlaid.data?.length ?? 0) > 0 || !z.string().uuid().safeParse(input.data.txId).success) {
    return done(byPlaid.error, "income override");
  }
  const { error } = await s.supabase.from("transactions").update({ income_override: input.data.counts }).eq("id", input.data.txId);
  return done(error, "income override");
}

const AliasInput = z.object({ merchantKey: z.string().min(1).max(200), alias: z.string().trim().max(40) });

/** A name for a person-to-person source ("Parents"); an empty name removes it. */
export async function setAlias(merchantKey: string, alias: string): Promise<Result> {
  const s = await session();
  if (!s) return { ok: false };
  const input = AliasInput.safeParse({ merchantKey, alias });
  if (!input.success) return { ok: false };
  if (input.data.alias === "") {
    const { error } = await s.supabase.from("counterparty_aliases").delete().eq("merchant_key", input.data.merchantKey);
    return done(error, "alias delete");
  }
  const { error } = await s.supabase
    .from("counterparty_aliases")
    .upsert({ user_id: s.user.id, merchant_key: input.data.merchantKey, alias: input.data.alias }, { onConflict: "user_id,merchant_key" });
  return done(error, "alias");
}
