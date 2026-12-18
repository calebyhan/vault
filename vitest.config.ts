import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The suite runs in UTC so "now"-sensitive tests don't depend on the machine's zone.
// Zone-specific cases pass an explicit time zone (e.g. America/New_York) instead.
process.env.TZ = "UTC";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    // Integration tests need local Supabase; they run from vitest.integration.config.ts.
    exclude: ["**/node_modules/**", "**/*.int.test.ts"],
    env: { TZ: "UTC" },
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      // Money math is held to a number; UI and route code isn't (Testing strategy).
      include: ["src/lib/finance/**/*.ts", "src/lib/ai/**/*.ts"],
      exclude: ["**/*.test.ts", "**/__tests__/**"],
      thresholds: {
        lines: 90,
        branches: 90,
      },
    },
  },
});
