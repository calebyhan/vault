// Local-Supabase helpers for integration tests. Never point these at a hosted project:
// they create and delete users.
import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function localAdmin(): SupabaseClient {
  const url = process.env.SUPABASE_API_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error(
      "Integration tests need local Supabase. Run `supabase start`, then " +
        "eval \"$(supabase status -o env | sed 's/^/export SUPABASE_/')\""
    );
  }
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
    throw new Error(`Refusing to run integration tests against a non-local Supabase (${url}).`);
  }
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

export const testTokenKey = randomBytes(32);

export async function createTestUser(db: SupabaseClient): Promise<string> {
  const id = randomUUID();
  const { error } = await db.auth.admin.createUser({ id, email: `int-${id}@example.test`, email_confirm: true });
  if (error) throw new Error(`createUser failed: ${error.message}`);
  return id;
}

export async function deleteTestUser(db: SupabaseClient, id: string) {
  // auth.users cascades to every vault table.
  await db.auth.admin.deleteUser(id);
}
