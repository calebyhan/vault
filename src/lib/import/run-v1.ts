import type { SupabaseClient } from "@supabase/supabase-js";
import { toCents } from "@/lib/finance/money";
import { shortInstitution } from "@/lib/format/institution";
import { fetchAll } from "@/lib/queries/finance";
import { normalizeV1, planImport, type V1Row } from "./v1";

// Runs the v1 import for one user against a Supabase project (service role). Dry run unless
// `write`; a write replaces any earlier v1 import (source = 'csv_v1'), so it can be rerun. The
// report holds counts, date ranges and account names only: no merchants or amounts.

const INSERT_CHUNK = 500;

export type V1ImportReport = {
  read: number;
  skipped: { transfers: number; badDates: number; zero: number };
  overlap: number;
  matched: number;
  dominant: { account: string; share: number } | null;
  imported: number;
  alreadyInPlaid: number;
  unassigned: number;
  byAccount: { account: string; count: number; from: string; to: string }[];
  written: number | null;
};

function must<T>(what: string, result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(`v1 import: ${what} failed: ${result.error.message}`);
  return result.data as T;
}

export async function runV1Import({ db, userId, v1Rows, write }: { db: SupabaseClient; userId: string; v1Rows: V1Row[]; write: boolean }): Promise<V1ImportReport> {
  const [plaidRows, accounts] = await Promise.all([
    fetchAll("plaid transactions", (a, b) =>
      db
        .from("transactions")
        .select("id, account_id, date, amount, merchant_key")
        .eq("user_id", userId)
        .eq("source", "plaid")
        .eq("pending", false)
        .order("date")
        .order("id")
        .range(a, b)
    ),
    db.from("accounts").select("id, name, display_name, plaid_items(institution_name)").eq("user_id", userId),
  ]);
  const label = new Map(
    (must("loading accounts", accounts) as unknown as { id: string; name: string | null; display_name: string | null; plaid_items: { institution_name: string } | null }[]).map((a) => [
      a.id,
      [a.plaid_items ? shortInstitution(a.plaid_items.institution_name) : null, a.display_name ?? a.name].filter(Boolean).join(" "),
    ])
  );

  const { txs, skipped } = normalizeV1(v1Rows);
  const { rows, summary } = planImport(
    txs,
    plaidRows.map((r) => ({ accountId: String(r.account_id), date: String(r.date), amountCents: toCents(r.amount as number) ?? 0, merchantKey: (r.merchant_key as string | null) ?? null }))
  );

  let written: number | null = null;
  if (write) {
    must("removing an earlier v1 import", await db.from("transactions").delete().eq("user_id", userId).eq("source", "csv_v1").select("id"));
    written = 0;
    for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
      const chunk = rows.slice(i, i + INSERT_CHUNK).map((r) => ({
        user_id: userId,
        account_id: r.accountId,
        pending: false,
        date: r.date,
        amount: (r.amountCents / 100).toFixed(2),
        merchant_name: r.merchantName,
        name: r.name,
        merchant_key: r.merchantKey,
        pfc_primary: r.pfcPrimary,
        pfc_detailed: r.pfcDetailed,
        pfc_confidence: r.pfcConfidence,
        source: "csv_v1",
      }));
      // One chunk at a time on purpose: a failed chunk stops the import before the next is sent.
      // react-doctor-disable-next-line react-doctor/async-await-in-loop
      written += (must("writing rows", await db.from("transactions").insert(chunk).select("id")) as unknown[]).length;
    }
  }

  const name = (id: string) => label.get(id) ?? "Unknown account";
  return {
    read: v1Rows.length,
    skipped,
    overlap: summary.overlap,
    matched: summary.matched,
    dominant: summary.dominant ? { account: name(summary.dominant.accountId), share: summary.dominant.share } : null,
    imported: summary.imported,
    alreadyInPlaid: summary.alreadyInPlaid,
    unassigned: summary.unassigned,
    byAccount: [...summary.byAccount].map(([id, v]) => ({ account: name(id), ...v })),
    written,
  };
}
