import { after, NextResponse, type NextRequest } from "next/server";
import { isCronAuthorized } from "@/lib/cron/auth";
import { alertPushesEnabled, getCronSecret, isProductionRuntime, recapPushesEnabled } from "@/lib/env";
import { loggedCategorizeLlm, loggedRecapLlm } from "@/lib/jobs/ai-usage";
import { runCategorization } from "@/lib/jobs/categorize";
import { runNotifications } from "@/lib/jobs/notifications";
import { runRecaps } from "@/lib/jobs/recap";
import { runSnapshot } from "@/lib/jobs/snapshot";
import { sendPushToUser } from "@/lib/notifications/send";
import { syncDeps } from "@/lib/plaid/server";
import { syncItem } from "@/lib/plaid/sync";
import { createAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The snapshot job syncs every Item before writing; Vercel Hobby allows up to 300 s.
export const maxDuration = 300;

type JobResult = { status: number; body: Record<string, unknown> };

const WEEK = /^\d{4}-\d{2}-\d{2}$/;

const JOBS: Record<string, (request: NextRequest) => Promise<JobResult>> = {
  // Every 15 minutes: record and deliver alerts (M3), then write a due weekly recap and categorize
  // one batch of unsure merchants (M4).
  // Its queries also keep the free Supabase project from pausing.
  notifications: async () => {
    try {
      const result = await runNotifications({
        db: createAdminClient(),
        now: () => new Date(),
        send: sendPushToUser,
        pushAlerts: alertPushesEnabled(),
        pushRecaps: recapPushesEnabled(),
      });
      // Model calls can outlast what a cron service waits, so they run after the response; the
      // recap's push goes out with the next tick's delivery. The recap goes first: it gets the
      // per-minute token budget before categorization.
      after(async () => {
        const db = createAdminClient();
        try {
          const recaps = await runRecaps({ db, now: () => new Date(), llm: loggedRecapLlm(db) });
          if (recaps.length > 0) console.log("[cron] recap", recaps.map(({ weekStart, status, source, failure }) => ({ weekStart, status, source, failure })));
        } catch (err) {
          console.error("[cron] recap failed", { message: err instanceof Error ? err.message : String(err) });
        }
        try {
          const categorized = await runCategorization({ db, now: () => new Date(), llm: loggedCategorizeLlm(db) });
          if (categorized.asked > 0 || (categorized.failure && categorized.failure !== "no model configured")) console.log("[cron] categorize", categorized);
        } catch (err) {
          console.error("[cron] categorize failed", { message: err instanceof Error ? err.message : String(err) });
        }
      });
      return { status: 200, body: { ...result } };
    } catch (err) {
      console.error("[cron] notifications failed", { message: err instanceof Error ? err.message : String(err) });
      return { status: 500, body: { error: "Notifications run failed" } };
    }
  },
  // Daily balance_snapshots (M2): schedule once a day, late evening in settings.time_zone.
  snapshot: async () => {
    // Answer the scheduler at once and do the work after the response: syncing every Item can
    // take longer than a cron service waits. Results and failures go to the function logs.
    after(async () => {
      try {
        const result = await runSnapshot({
          db: createAdminClient(),
          now: () => new Date(),
          // Built per Item, so a Plaid config error fails that Item's sync, not the snapshot.
          syncItem: (itemId) => syncItem(itemId, syncDeps()),
        });
        console.log("[cron] snapshot done", { written: result.written, synced: result.synced });
      } catch (err) {
        console.error("[cron] snapshot failed", { message: err instanceof Error ? err.message : String(err) });
      }
    });
    return { status: 202, body: { accepted: true } };
  },
  // Manual recap for one week (?week=YYYY-MM-DD, a Monday): rewrites it and pushes nothing. Used to
  // generate past weeks for reading before recap pushes go on. Returns only metadata, never text.
  recap: async (request) => {
    const week = request.nextUrl.searchParams.get("week") ?? "";
    if (!WEEK.test(week) || new Date(`${week}T12:00:00Z`).getUTCDay() !== 1) {
      return { status: 400, body: { error: "week must be a Monday, as YYYY-MM-DD" } };
    }
    try {
      const db = createAdminClient();
      const recaps = await runRecaps({ db, now: () => new Date(), llm: loggedRecapLlm(db) }, { weekStart: week });
      return { status: 200, body: { recaps: recaps.map(({ weekStart, status, source, failure }) => ({ weekStart, status, source, failure })) } };
    } catch (err) {
      console.error("[cron] manual recap failed", { message: err instanceof Error ? err.message : String(err) });
      return { status: 500, body: { error: "Recap run failed" } };
    }
  },
};

async function handle(request: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  if (!isCronAuthorized(request.headers.get("authorization"), getCronSecret(), isProductionRuntime())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { job } = await params;
  const run = Object.hasOwn(JOBS, job) ? JOBS[job] : undefined;
  if (!run) return NextResponse.json({ error: "Unknown job" }, { status: 404 });

  const startedAt = new Date().toISOString();
  const { status, body } = await run(request);
  return NextResponse.json({ ok: status < 400, job, startedAt, ...body }, { status });
}

export const GET = handle;
export const POST = handle;
