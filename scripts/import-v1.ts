// One-time import of v1's history (plan: After MVP: v1 history import).
//
//   npm run import:v1                 dry run: report what would be imported, write nothing
//   npm run import:v1 -- --write      write it (replaces any earlier v1 import, so it can be rerun)
//   --db <path>                       v1's database (default: v1's Electron data folder)
//
// Reads NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY and ALLOWED_USER_ID from the environment, so
// it runs against whichever project those name. v1's file is opened read-only. The report has
// counts, date ranges and account names only: never merchants or amounts.
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createClient } from "@supabase/supabase-js";
import { runV1Import } from "../src/lib/import/run-v1";
import type { V1Row } from "../src/lib/import/v1";

const WRITE = process.argv.includes("--write");
const dbFlag = process.argv.indexOf("--db");
const DB_PATH = dbFlag > -1 ? process.argv[dbFlag + 1] : join(homedir(), "Library", "Application Support", "vault", "transactions.db");

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}.`);
    process.exit(2);
  }
  return value;
}

function readV1(path: string): V1Row[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db
      .prepare("select id, date, merchant, amount, category, transaction_type, raw_description, original_currency, usd_amount from transactions order by id")
      .all() as unknown as V1Row[];
  } finally {
    db.close();
  }
}

async function main() {
  const url = env("NEXT_PUBLIC_SUPABASE_URL");
  const db = createClient(url, env("SUPABASE_SECRET_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
  const report = await runV1Import({ db, userId: env("ALLOWED_USER_ID"), v1Rows: readV1(DB_PATH), write: WRITE });

  console.log(`${WRITE ? "Imported into" : "Dry run against"} ${new URL(url).host}`);
  console.log(`v1 rows read: ${report.read}`);
  console.log(`  left out: ${report.skipped.transfers} transfers (no direction), ${report.skipped.badDates} impossible dates, ${report.skipped.zero} zero amounts`);
  console.log(`Matching against Plaid: ${report.matched} of ${report.overlap} v1 rows in Plaid's range found a match`);
  console.log(`  most of them on: ${report.dominant ? `${report.dominant.account} (${Math.round(report.dominant.share * 100)}%)` : "no clear majority"}`);
  console.log(`Older than Plaid's history, to import: ${report.imported}`);
  for (const a of report.byAccount) console.log(`  ${a.account}: ${a.count} rows, ${a.from} to ${a.to}`);
  console.log(`Already covered by Plaid: ${report.alreadyInPlaid}`);
  console.log(`Couldn't place on an account (skipped): ${report.unassigned}`);
  if (report.written !== null) console.log(`Written: ${report.written}`);
  else console.log("Nothing written. Run again with --write to import.");
}

main().catch((err: unknown) => {
  console.error("v1 import failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
