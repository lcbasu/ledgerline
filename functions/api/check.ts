import { sarvamClient } from "../../src/adapters/sarvam";
import { normaliseGstin } from "../../src/core/gstin";
import { demoBooks } from "../../src/data/books";
import { runPipeline, type PipelineEvent } from "../../src/pipeline";
import { SAMPLES } from "../../src/samples";
import { intVar, nowIso, problem, sha256Hex, workspaceOf, type Env } from "../_lib/env";
import { estimatePages, sniff } from "../_lib/files";
import { audit, bookedFor, d1Budget, d1Cache } from "../_lib/store";

const MAX_BYTES = 10 * 1024 * 1024;
const LANGS = /^(auto|[a-z]{2,3}-IN)$/;

/**
 * POST /api/check — multipart: `file` (PDF/PNG/JPG/TIFF) or `sample` (s1..s4), optional `language`.
 * Streams NDJSON PipelineEvents so the cost meter ticks as each step finishes, then a `saved` event.
 */
export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  const { request, env } = ctx;
  const workspace = workspaceOf(request);
  if (!workspace) return problem(400, "workspace", "Missing x-workspace header.");

  let form: FormData;
  try { form = await request.formData(); } catch { return problem(400, "form", "Send multipart/form-data with a file."); }
  const language = String(form.get("language") ?? "auto");
  if (!LANGS.test(language)) return problem(400, "language", "Unknown language code.");

  let buf: ArrayBuffer, filename: string, sampleId: string | null = null;
  const sample = form.get("sample");
  const file = form.get("file");
  if (typeof sample === "string" && sample) {
    const s = SAMPLES.find((x) => x.id === sample);
    if (!s) return problem(400, "sample", "Unknown sample.");
    const r = await env.ASSETS.fetch(new URL(s.file, request.url));
    if (!r.ok) return problem(500, "sample", "Sample file missing.");
    buf = await r.arrayBuffer();
    filename = s.file.split("/").pop()!;
    sampleId = s.id;
  } else if (file && typeof file !== "string") {
    if (file.size > MAX_BYTES) return problem(413, "too_large", "Keep invoices under 10 MB.");
    buf = await file.arrayBuffer();
    filename = (file.name || "invoice").replace(/[^\w.\- ]+/g, "_").slice(0, 120);
  } else {
    return problem(400, "file", "Attach an invoice file.");
  }

  const kind = sniff(buf);
  if (!kind) return problem(415, "type", "Ledgerline reads PDF, PNG, JPG and TIFF invoices.");
  const pages = estimatePages(buf, kind.mime);
  const maxPages = intVar(env.MAX_PAGES_PER_INVOICE, 4);
  if (pages > maxPages) return problem(413, "pages", `This file has ${pages} pages; the demo reads up to ${maxPages} per invoice.`);

  const sha = await sha256Hex(buf);
  const sarvam = env.SARVAM_API_KEY ? sarvamClient(env.SARVAM_API_KEY) : null;
  const books = demoBooks(await bookedFor(env.DB, workspace));
  const checkId = crypto.randomUUID();

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const enc = new TextEncoder();
  const send = async (e: PipelineEvent | Record<string, unknown>) => { await writer.write(enc.encode(JSON.stringify(e) + "\n")); };

  const work = (async () => {
    try {
      await send({ type: "start", checkId, live: Boolean(sarvam), pages, filename, mime: kind.mime, sample: sampleId });
      const out = await runPipeline(
        { file: new Blob([buf], { type: kind.mime }), filename, sha256: sha, language: language === "auto" ? null : language, estimatedPages: pages },
        { sarvam, cache: d1Cache(env.DB), budget: await d1Budget(env, request), books, emit: send },
      );
      if (!out) return;
      const cost = out.steps.reduce((s, x) => s + x.costMicros, 0);
      const ms = out.steps.reduce((s, x) => s + x.ms, 0);
      const basis = out.steps[0]?.basis ?? "rules";
      await env.DB.prepare(
        `INSERT INTO checks (id, workspace, created_at, sha256, filename, mime, sample, supplier, supplier_gstin, invoice_number, total_paise, pay_now_paise, hold_paise, outcome, cost_micros, ms, basis, steps, result)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        checkId, workspace, nowIso(), sha, filename, kind.mime, sampleId,
        out.match.vendor?.name ?? out.invoice.supplierName.value ?? null, normaliseGstin(out.invoice.supplierGstin.value) || null, out.invoice.invoiceNumber.value,
        out.match.invoiceTotalPaise, out.match.payNowPaise, out.match.holdPaise, out.match.outcome, cost, ms, basis,
        JSON.stringify(out.steps), JSON.stringify({ invoice: out.invoice, match: out.match, note: out.note }),
      ).run();
      await audit(env.DB, checkId, workspace, "ledgerline", "read", { basis, pages: out.invoice.pages, costMicros: out.steps[0]?.costMicros ?? 0 });
      await audit(env.DB, checkId, workspace, "ledgerline", "matched", { outcome: out.match.outcome, exceptions: out.match.exceptions.map((e) => e.code), payNowPaise: out.match.payNowPaise, holdPaise: out.match.holdPaise });
      if (out.note) await audit(env.DB, checkId, workspace, "ledgerline", "note_drafted", { language: out.note.language, by: out.note.by });
      if (out.match.outcome === "auto_clear") await audit(env.DB, checkId, workspace, "ledgerline", "auto_cleared", { payNowPaise: out.match.payNowPaise });
      await send({ type: "saved", checkId });
    } catch (e) {
      await send({ type: "error", code: "internal", message: (e as Error).message || "Something broke while checking this invoice." });
    } finally {
      await writer.close();
    }
  })();
  ctx.waitUntil(work);

  return new Response(readable, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
};
