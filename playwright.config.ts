import { defineConfig, devices } from "@playwright/test";
import { E2E } from "./e2e/support/constants";

// Layer 4 (Testing strategy): a small smoke set on a 390×844 phone viewport against
// `next build && next start`, backed by the local Supabase stack. Expects the build to
// have been made with the same NEXT_PUBLIC_* values (see README → Testing).

const port = 3100;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${port}`,
    ...devices["iPhone 13"],
    viewport: { width: 390, height: 844 },
    // Chromium only: WebKit isn't needed for these checks and keeps CI fast.
    browserName: "chromium",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npx next start -p ${port}`,
    url: `http://localhost:${port}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: E2E.supabaseUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: E2E.publishableKey,
      SUPABASE_SECRET_KEY: E2E.secretKey,
      NEXT_PUBLIC_APP_URL: `http://localhost:${port}`,
      ALLOWED_USER_ID: E2E.allowedUser.id,
      CRON_SECRET: E2E.cronSecret,
    },
  },
});
