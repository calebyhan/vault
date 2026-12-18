import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Layer 3: the sync engine against the local Supabase stack (`supabase start`).
// Needs SUPABASE_API_URL and SUPABASE_SECRET_KEY from `supabase status -o env`.
process.env.TZ = "UTC";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.int.test.ts"],
    env: { TZ: "UTC" },
    // One database: run files one after another.
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
