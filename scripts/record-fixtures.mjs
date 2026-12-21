#!/usr/bin/env node
// Replaces the synthetic demo fixtures with REAL Sarvam Document AI responses for the four samples.
// Needs SARVAM_API_KEY in a git-ignored .env (fill it yourself). Cost: 4 pages × ₹1.00 = ₹4.00.
//   npm run record
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
if (existsSync(join(root, ".env"))) {
  for (const line of readFileSync(join(root, ".env"), "utf8").split("\n")) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const key = process.env.SARVAM_API_KEY;
if (!key) { console.error("Set SARVAM_API_KEY in .env first."); process.exit(1); }

// Node 22.6+ strips TypeScript types on import, so the app's own schema is the one recorded against.
const { INVOICE_SCHEMA: schema } = await import("../src/core/extract-schema.ts");
const path = join(root, "src/adapters/fixtures.json");
const fixtures = JSON.parse(readFileSync(path, "utf8"));
const H = { "api-subscription-key": key };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg" };

for (const [id, f] of Object.entries(fixtures)) {
  const bytes = readFileSync(join(root, "public/samples", f.file));
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: MIME[f.file.split(".").pop()] }), f.file);
  form.append("schema", JSON.stringify(schema));
  form.append("language", f.language);
  form.append("mode", "basic");
  const t0 = Date.now();
  const sha = createHash("sha256").update(bytes).digest("hex");
  let r = await fetch("https://api.sarvam.ai/doc-ai/v1/job/extract", { method: "POST", body: form, headers: { ...H, "Idempotency-Key": `record:${sha}` } });
  if (!r.ok) { console.error(id, r.status, await r.text()); process.exit(1); }
  const job = await r.json();
  let status = job.status;
  while (!["completed", "partially_completed", "failed", "rejected"].includes(status)) {
    await sleep(1500);
    status = (await (await fetch(`https://api.sarvam.ai/doc-ai/v1/job/${job.job_id}/status`, { headers: H })).json()).status;
  }
  if (status !== "completed" && status !== "partially_completed") { console.error(id, status); process.exit(1); }
  const res = await (await fetch(`https://api.sarvam.ai/doc-ai/v1/job/${job.job_id}/results`, { headers: H })).json();
  fixtures[id] = { ...f, sha256: sha, recorded: true, recordedAt: new Date().toISOString(), ms: Date.now() - t0, response: res };
  console.log(`✓ ${id} ${status} in ${((Date.now() - t0) / 1000).toFixed(1)} s, pages ${res.usage?.pages_succeeded ?? "?"}`);
}
writeFileSync(path, JSON.stringify(fixtures, null, 1) + "\n");
console.log("✓ wrote", path, "— run `npm test` to see how the real readings match the expected values.");
