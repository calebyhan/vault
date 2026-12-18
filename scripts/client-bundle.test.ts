import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { clientImportViolations, findForbidden } from "./client-bundle.mjs";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe("client bundle guards", () => {
  it("flags secret names in client JavaScript", () => {
    expect(findForbidden('const k = process.env.NEXT_PUBLIC_SUPABASE_URL')).toEqual([]);
    expect(findForbidden('x("TOKEN_ENCRYPTION_KEY")')).toEqual(["TOKEN_ENCRYPTION_KEY"]);
  });

  it("flags a client component importing server-only code", () => {
    expect(clientImportViolations('"use client";\nimport { getPlaidClient } from "@/lib/plaid/client";')).toHaveLength(1);
    expect(clientImportViolations('"use client";\nimport type { LinkKind } from "@/lib/plaid/link";')).toEqual([]);
    expect(clientImportViolations('import { getPlaidClient } from "@/lib/plaid/client";')).toEqual([]);
  });

  it("no client component in src imports Plaid, crypto or server Supabase code (Gate A)", () => {
    const offenders = walk("src")
      .map((path) => ({ path, lines: clientImportViolations(readFileSync(path, "utf8")) }))
      .filter((v) => v.lines.length > 0);
    expect(offenders).toEqual([]);
  });
});
