// Local-only E2E identities. These users exist only in the local Supabase stack, which
// enables email/password for tests; the production project never does (Testing strategy).

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set. Run \`supabase start\`, then export its values: ` +
        "eval \"$(supabase status -o env | sed 's/^/export SUPABASE_/')\""
    );
  }
  return value;
}

export const E2E = {
  get supabaseUrl() {
    return env("SUPABASE_API_URL");
  },
  get publishableKey() {
    return env("SUPABASE_PUBLISHABLE_KEY");
  },
  get secretKey() {
    return env("SUPABASE_SECRET_KEY");
  },
  cronSecret: "e2e-only-cron-secret-not-used-anywhere-else",
  allowedUser: {
    id: "11111111-1111-4111-8111-111111111111",
    email: "owner@e2e.test",
    password: "e2e-only-password-owner",
  },
  otherUser: {
    id: "22222222-2222-4222-8222-222222222222",
    email: "someone-else@e2e.test",
    password: "e2e-only-password-other",
  },
} as const;
