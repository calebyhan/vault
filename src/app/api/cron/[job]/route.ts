import { NextResponse, type NextRequest } from "next/server";
import { isCronAuthorized } from "@/lib/cron/auth";
import { getCronSecret, isProductionRuntime } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type JobResult = { status: number; body: Record<string, unknown> };

const JOBS: Record<string, () => Promise<JobResult>> = {
  // Every 15 minutes. M3 adds alerts; M4 adds the recap check and AI categorization.
  // Until then it makes one cheap query, which keeps the free Supabase project from pausing.
  notifications: async () => {
    const supabase = createAdminClient();
    const { error } = await supabase.from("push_subscriptions").select("id", { count: "exact", head: true });
    if (error) {
      console.error("[cron] notifications keep-alive query failed", { code: error.code, message: error.message });
      return { status: 500, body: { error: "Database query failed" } };
    }
    return { status: 200, body: { ran: [] } };
  },
  // Daily balance_snapshots, from M2.
  snapshot: async () => ({ status: 501, body: { error: "snapshot starts in M2" } }),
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
