#!/usr/bin/env node
// CI guard: every fixture's sha256 must equal its sample file's bytes, or the demo would miss it.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
const root = resolve(new URL("..", import.meta.url).pathname);
const fx = JSON.parse(readFileSync(join(root, "src/adapters/fixtures.json"), "utf8"));
let bad = 0;
for (const [id, f] of Object.entries(fx)) {
  const sha = createHash("sha256").update(readFileSync(join(root, "public/samples", f.file))).digest("hex");
  if (sha !== f.sha256) { console.error(`✗ ${id}: ${f.file} changed; run npm run samples && node scripts/build-fixtures.mjs`); bad++; }
  else console.log(`✓ ${id} ${f.recorded ? "recorded" : "synthetic"}`);
}
process.exit(bad ? 1 : 0);
