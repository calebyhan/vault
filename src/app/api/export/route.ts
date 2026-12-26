import { NextResponse, type NextRequest } from "next/server";
import { buildExport, transactionsCsv, type ExportInput } from "@/lib/export/portable";
import { shortInstitution } from "@/lib/format/institution";
import { fetchAll, type Row } from "@/lib/queries/finance";

/** A page of rows; the column list is a runtime string, so supabase-js can't infer the row type. */
type Page = PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;
import { getSession } from "@/lib/supabase/server";
import { zonedDateKey } from "@/lib/time-zone";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/export?format=json|csv (plan: Settings → Data export). Read with my own session, so RLS
// decides what's mine; JSON is everything exportable, CSV is the ledger.

const TX_COLUMNS =
  "id, account_id, plaid_transaction_id, pending_transaction_id, pending, date, authorized_date, amount, merchant_name, name, merchant_key, pfc_primary, pfc_detailed, pfc_confidence, category_override, effective_category, category_source, note, income_override, spending_override, refund_expected_by, source, created_at";

export async function GET(request: NextRequest) {
  const { supabase: db, user } = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const format = request.nextUrl.searchParams.get("format") ?? "json";
  if (format !== "json" && format !== "csv") return NextResponse.json({ error: "format must be json or csv" }, { status: 400 });

  try {
    const mine = (table: string, columns = "*") => db.from(table).select(columns).eq("user_id", user.id);
    const rows = async (what: string, query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> => {
      const { data, error } = await query;
      if (error) throw new Error(`${what}: ${error.message}`);
      return (data ?? []) as Row[];
    };

    const [institutions, accounts, transactions] = await Promise.all([
      rows("items", mine("plaid_items", "id, institution_name")),
      rows("accounts", mine("accounts")),
      fetchAll("transactions", (a, b) => mine("v_transactions", TX_COLUMNS).order("date", { ascending: false }).order("id").range(a, b) as unknown as Page),
    ]);
    const filename = `vault-${zonedDateKey(new Date(), "America/New_York")}`;
    const headers = { "cache-control": "no-store" };

    if (format === "csv") {
      const institution = new Map(institutions.map((i) => [String(i.id), shortInstitution(String(i.institution_name))]));
      const labels = new Map(
        accounts.map((a) => [String(a.id), [institution.get(String(a.item_id)), a.display_name ?? a.name, a.mask].filter(Boolean).join(" ")])
      );
      return new NextResponse(transactionsCsv(transactions, labels), {
        headers: { ...headers, "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${filename}-transactions.csv"` },
      });
    }

    const [snapshots, liabilities, streams, holdings, rules, aliases, alerts, recaps, settings, prefs] = await Promise.all([
      fetchAll("snapshots", (a, b) => mine("balance_snapshots").order("snapshot_date").order("account_id").range(a, b) as unknown as Page),
      rows("liabilities", mine("liabilities")),
      rows("streams", mine("recurring_streams")),
      rows("holdings", mine("holdings")),
      rows("rules", mine("merchant_rules")),
      rows("aliases", mine("counterparty_aliases")),
      rows("alerts", mine("alerts").order("created_at")),
      rows("recaps", mine("ai_recaps").order("week_start")),
      rows("settings", mine("settings")),
      rows("preferences", mine("notification_preferences")),
    ]);
    const securityIds = [...new Set(holdings.map((h) => String(h.plaid_security_id)))];
    const merchantKeys = [...new Set(transactions.map((t) => t.merchant_key).filter((k): k is string => typeof k === "string"))];
    const [securities, aiCategories] = await Promise.all([
      securityIds.length ? rows("securities", db.from("securities").select("*").in("plaid_security_id", securityIds)) : [],
      merchantKeys.length ? rows("ai categories", db.from("merchant_ai_categories").select("*").in("merchant_key", merchantKeys)) : [],
    ]);

    const input: ExportInput = {
      institutions,
      accounts,
      transactions,
      balance_snapshots: snapshots,
      liabilities,
      recurring_streams: streams,
      holdings,
      securities,
      merchant_rules: rules,
      counterparty_aliases: aliases,
      alerts,
      ai_recaps: recaps,
      settings,
      notification_preferences: prefs,
      merchant_ai_categories: aiCategories,
    };
    return new NextResponse(JSON.stringify(buildExport(input, new Date()), null, 2), {
      headers: { ...headers, "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${filename}.json"` },
    });
  } catch (err) {
    console.error("[export] failed", { message: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "Export failed" }, { status: 500 });
  }
}
