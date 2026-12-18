import { after, NextResponse, type NextRequest } from "next/server";
import { isCronAuthorized } from "@/lib/cron/auth";
import { alertPushesEnabled, getCronSecret, isProductionRuntime } from "@/lib/env";
import { runNotifications } from "@/lib/jobs/notifications";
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

const JOBS: Record<string, () => Promise<JobResult>> = {
  // Every 15 minutes: record and deliver alerts (M3); M4 adds the recap check and AI categorization.
  // Its queries also keep the free Supabase project from pausing.
  notifications: async () => {
    try {
      const result = await runNotifications({
        db: createAdminClient(),
        now: () => new Date(),
        send: sendPushToUser,
        pushAlerts: alertPushesEnabled(),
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
  // Manual recap trigger, from M4.
  recap: async () => ({ status: 501, body: { error: "recap starts in M4" } }),
};

async function handle(request: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  if (!isCronAuthorized(request.headers.get("authorization"), getCronSecret(), isProductionRuntime())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { job } = await params;
  const run = Object.hasOwn(JOBS, job) ? JOBS[job] : undefined;
  if (!run) return NextResponse.json({ error: "Unknown job" }, { status: 404 });

  const startedAt = new Date().toISOString();
  const { status, body } = await run();
  return NextResponse.json({ ok: status < 400, job, startedAt, ...body }, { status });
}

export const GET = handle;
export const POST = handle;
