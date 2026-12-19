import { execFileSync } from "node:child_process";

// SQL against the local Supabase Postgres, for tests that need the database to misbehave on purpose.
// It runs inside the container `supabase start` made (supabase_db_<project_id>, project_id "vault").
const CONTAINER = process.env.E2E_DB_CONTAINER ?? "supabase_db_vault";

export function localSql(sql: string): void {
  execFileSync("docker", ["exec", CONTAINER, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { stdio: "pipe" });
}

/** Runs `body` while the signed-in role can't read `table`, so a page's query fails for real; always restores it. */
export async function withoutReadAccess(table: string, body: () => Promise<void>): Promise<void> {
  if (!/^[a-z_]+$/.test(table)) throw new Error(`not a table name: ${table}`);
  localSql(`revoke select on public.${table} from authenticated`);
  try {
    await body();
  } finally {
    localSql(`grant select on public.${table} to authenticated`);
  }
}
