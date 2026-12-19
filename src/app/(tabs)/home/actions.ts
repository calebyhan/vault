"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { loggedRecapLlm } from "@/lib/jobs/ai-usage";
import { runRecaps } from "@/lib/jobs/recap";
import { createAdminClient, getSession } from "@/lib/supabase/server";

const AlertId = z.string().uuid();
const WeekStart = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 1);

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

/** Rewrite a ready recap (at most 3 times a week). Writes go through the service role: recaps are read-only to the user. */
export async function regenerateRecap(weekStart: string): Promise<{ ok: boolean }> {
  const { user } = await getSession();
  if (!user) return { ok: false };
  const parsed = WeekStart.safeParse(weekStart);
  if (!parsed.success) return { ok: false };
  try {
    const db = createAdminClient();
    const done = await runRecaps(
      { db, now: () => new Date(), llm: loggedRecapLlm(db) },
      { userId: user.id, weekStart: parsed.data, regenerate: true }
    );
    revalidatePath("/home");
    return { ok: done.length > 0 };
  } catch (err) {
    console.error("[home] regenerate failed", { message: err instanceof Error ? err.message : String(err) });
    return { ok: false };
  }
}
