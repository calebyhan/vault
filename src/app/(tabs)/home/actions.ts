"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/supabase/server";

const AlertId = z.string().uuid();

/** Dismiss an alert from Needs attention. RLS and the column grant limit this to my own dismissed_at. */
export async function dismissAlert(id: string): Promise<{ ok: boolean }> {
  // Server actions can be POSTed from anywhere the page is reachable: check the session first.
  const { supabase, user } = await getSession();
  if (!user) return { ok: false };
  const parsed = AlertId.safeParse(id);
  if (!parsed.success) return { ok: false };
  const { error } = await supabase
    .from("alerts")
    .update({ dismissed_at: new Date().toISOString() })
    .eq("id", parsed.data)
    .is("dismissed_at", null);
  if (error) {
    console.error("[home] dismiss failed", { code: error.code, message: error.message });
    return { ok: false };
  }
  revalidatePath("/home");
  return { ok: true };
}
