#!/usr/bin/env node
// CI step "fixture leak check" (Testing strategy, Rule zero). Exits 1 on any finding.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { findEnvFiles, findLeaks } from "./fixture-leaks.mjs";

const SCANNED = [/^src\/test\/fixtures\//, /^supabase\/seed.*\.sql$/, /^supabase\/tests\//, /^e2e\/fixtures\//];

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
let failures = 0;

for (const path of findEnvFiles(tracked)) {
  console.error(`✗ ${path}: .env files must never be committed`);
  failures += 1;
}

const scanned = tracked.filter((path) => SCANNED.some((re) => re.test(path)));
for (const path of scanned) {
  for (const leak of findLeaks(readFileSync(path, "utf8"))) {
    console.error(`✗ ${path}:${leak.line}: ${leak.kind} (${leak.match})`);
    failures += 1;
  }
}

if (failures > 0) {
  console.error(`\nFixture leak check failed with ${failures} finding(s). Fixtures must be synthetic or from Plaid Sandbox.`);
  process.exit(1);
}
console.log(`Fixture leak check passed (${scanned.length} fixture file(s) scanned, no .env files tracked).`);
