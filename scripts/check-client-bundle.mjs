#!/usr/bin/env node
// CI step after `next build`: fail if any client JavaScript mentions a secret or server-only marker.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { findForbidden } from "./client-bundle.mjs";

const root = ".next/static";
if (!existsSync(root)) {
  console.error("No .next/static; run `next build` first.");
  process.exit(1);
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : name.endsWith(".js") ? [path] : [];
  });
}

const files = walk(root);
let failures = 0;
for (const file of files) {
  for (const marker of findForbidden(readFileSync(file, "utf8"))) {
    console.error(`✗ ${file}: contains ${marker}`);
    failures += 1;
  }
}
if (failures > 0) process.exit(1);
console.log(`Client bundle check passed (${files.length} files scanned).`);
