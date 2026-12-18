import { loadEnvConfig } from "@next/env";
import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// The test process needs the Sandbox keys and the local TOKEN_ENCRYPTION_KEY (to run reset_login on
// the stored token); load .env.local the way Next does. Values already exported win.
loadEnvConfig(process.cwd());

// Live Plaid Sandbox through the real UI (Gate A: link, reset_login, Reconnect in update mode).
// Not in CI's e2e job: it needs the Sandbox keys from .env.local, which `next start` loads.
//   eval "$(supabase status -o env | sed 's/^/export SUPABASE_/')"; npm run e2e:live
export default defineConfig({
  ...base,
  testDir: "./e2e-live",
  retries: 0,
  timeout: 300_000,
  use: { ...base.use, trace: "retain-on-failure", actionTimeout: 10_000 },
});
