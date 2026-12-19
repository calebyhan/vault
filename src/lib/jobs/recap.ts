import type { SupabaseClient } from "@supabase/supabase-js";
import { recapDue, recapEligibility } from "@/lib/ai/recap-eligibility";
import { generateRecap, type RecapLlm } from "@/lib/ai/recap";
import { firstSentence, recapPushTitle } from "@/lib/ai/recap-template";
import { toCents } from "@/lib/finance/money";
import { recapFacts } from "@/lib/finance/recap-facts";
import { addDateKeyDays } from "@/lib/time-zone";
import { REGENERATIONS_PER_WEEK } from "@/lib/views/recap";
import { loadFinance } from "@/lib/queries/finance";

// The weekly recap step of the notifications tick (plan: Weekly recap → When it runs). Each tick
// asks whether last week's recap is due and still missing; stale data writes an `incomplete` row
// and retries next tick, until Wednesday 08:00 when it's written anyway. A ready recap is never
// rewritten by the tick. Its push is recorded as a `weekly_recap` alert, which the tick's delivery
// sends (behind RECAP_PUSHES). A manual run names a user and week, rewrites it, and pushes nothing.

export type RecapDeps = { db: SupabaseClient; now: () => Date; llm: RecapLlm | null };
/** weekStart: a manual run for that week. regenerate: the card's Regenerate, limited per week. */
// A server-only type (the cron tick and the session-checked Regenerate action), not a client write.
// react-doctor-disable-next-line react-doctor/supabase-client-owned-authz-field
export type RecapRunOptions = { userId?: string; weekStart?: string; regenerate?: boolean };
export type RecapRunResult = { userId: string; weekStart: string; status: "ready" | "incomplete"; source: "llm" | "template"; failure: string | null };

function must<T>(what: string, result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(`recap: ${what} failed: ${result.error.message}`);
  return result.data as T;
}

async function recapUsers(db: SupabaseClient): Promise<string[]> {
  const owners = must("loading users", await db.from("plaid_items").select("user_id").neq("status", "revoked")) as { user_id: string }[];
  return [...new Set(owners.map((o) => o.user_id))];
}

export async function runRecaps({ db, now: clock, llm }: RecapDeps, options: RecapRunOptions = {}): Promise<RecapRunResult[]> {
  const now = clock();
  const manual = options.weekStart !== undefined;
  const users = options.userId ? [options.userId] : await recapUsers(db);
  const results: RecapRunResult[] = [];

  for (const userId of users) {
    const data = await loadFinance(db, userId, now);
    const timeZone = data.settings.timeZone;
    // A manual run never waits: its cutoff is now, so problems become notes.
    const due = manual ? { weekStart: options.weekStart!, cutoff: now } : recapDue(now, timeZone);
    if (!due) continue;
    const { weekStart } = due;

    const existing = must(
      "loading recap",
      await db.from("ai_recaps").select("status, regenerations").eq("user_id", userId).eq("week_start", weekStart).maybeSingle()
    ) as { status: string; regenerations: number } | null;
    if (!manual && existing?.status === "ready") continue;
    if (options.regenerate && (existing?.status !== "ready" || existing.regenerations >= REGENERATIONS_PER_WEEK)) continue;

    const eligibility = recapEligibility(data.items, now, due.cutoff, timeZone);
    if (eligibility.status === "wait") {
      must(
        "recording incomplete recap",
        await db.from("ai_recaps").upsert({
          user_id: userId,
          week_start: weekStart,
          status: "incomplete",
          body: `Last week's recap is waiting on fresh data. ${eligibility.reasons.join(" ")}`,
          source: "template",
          model: null,
          prompt_version: null,
          facts: { reasons: eligibility.reasons },
          created_at: now.toISOString(),
        })
      );
      results.push({ userId, weekStart, status: "incomplete", source: "template", failure: null });
      continue;
    }

    const weekEnd = addDateKeyDays(weekStart, 6);
    const [snapshotRows, aliasRows, firstRow] = await Promise.all([
      db
        .from("balance_snapshots")
        .select("account_id, snapshot_date, current_balance, available_balance")
        .eq("user_id", userId)
        .in("snapshot_date", [addDateKeyDays(weekStart, -1), weekEnd]),
      db.from("counterparty_aliases").select("merchant_key, alias").eq("user_id", userId),
      db.from("transactions").select("date").eq("user_id", userId).order("date").limit(1).maybeSingle(),
    ]);
    const snapshots = (must("loading snapshots", snapshotRows) as Record<string, unknown>[]).map((r) => ({
      accountId: String(r.account_id),
      date: String(r.snapshot_date),
      currentCents: toCents(r.current_balance as number | null),
      availableCents: toCents(r.available_balance as number | null),
    }));
    const aliases = new Map((must("loading aliases", aliasRows) as { merchant_key: string; alias: string }[]).map((a) => [a.merchant_key, a.alias]));
    const first = must("loading history start", firstRow) as { date: string } | null;

    const facts = recapFacts(
      {
        accounts: data.accounts,
        txs: data.txs,
        streams: data.streams,
        liabilities: data.liabilities,
        snapshots,
        aliases,
        historyStart: first?.date ?? null,
        notes: eligibility.notes,
      },
      weekStart
    );
    const recap = await generateRecap(facts, llm);
    if (recap.failure && llm) console.warn("[recap] used the template", { weekStart, failure: recap.failure });

    must(
      "storing recap",
      await db.from("ai_recaps").upsert({
        user_id: userId,
        week_start: weekStart,
        status: "ready",
        body: recap.body,
        source: recap.source,
        model: recap.model,
        prompt_version: recap.promptVersion,
        facts,
        created_at: now.toISOString(),
        // Left out otherwise, so a manual rewrite keeps the count.
        ...(options.regenerate && { regenerations: existing!.regenerations + 1 }),
      })
    );

    if (!manual) {
      must(
        "recording recap push",
        await db.from("alerts").upsert(
          {
            user_id: userId,
            type: "weekly_recap",
            dedupe_key: weekStart,
            payload: { title: recapPushTitle(facts), body: firstSentence(recap.body), url: "/home#recap" },
            created_at: now.toISOString(),
          },
          { onConflict: "user_id,type,dedupe_key", ignoreDuplicates: true }
        )
      );
    }
    results.push({ userId, weekStart, status: "ready", source: recap.source, failure: recap.failure });
  }
  return results;
}
