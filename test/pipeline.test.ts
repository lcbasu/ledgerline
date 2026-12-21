import { fixtureById } from "../src/adapters/fixtures";
import { sarvamClient, type SarvamClient } from "../src/adapters/sarvam";
import type { SarvamExtractResult } from "../src/core/normalise";
import { demoBooks } from "../src/data/books";
import { runPipeline, type ExtractCache, type PipelineEvent } from "../src/pipeline";

const books = () => demoBooks([], "2026-12-21");
const memCache = (): ExtractCache & { map: Map<string, SarvamExtractResult> } => {
  const map = new Map<string, SarvamExtractResult>();
  return { map, get: async (s, l) => map.get(`${s}:${l}`) ?? null, put: async (s, l, r) => void map.set(`${s}:${l}`, r) };
};
const open = { reserve: async () => null };
const input = (id: string, sha?: string) => ({ file: new Blob(["x"]), filename: `${id}.pdf`, sha256: sha ?? fixtureById(id)!.sha256, language: null, estimatedPages: 1 });

function fakeSarvam(note: { local: string; english: string } | null, calls = { extract: 0, chat: 0 }): SarvamClient & { calls: typeof calls } {
  return {
    calls,
    async extract() { calls.extract++; return structuredClone(fixtureById("s1")!.response); },
    async chat() {
      calls.chat++;
      if (!note) throw new Error("down");
      return { text: JSON.stringify(note), usage: { prompt_tokens: 1200, completion_tokens: 600, cached_tokens: 0 } };
    },
  };
}

describe("pipeline", () => {
  it("demo mode replays a fixture, prices it at list, drafts a template note for ₹0", async () => {
    const ev: PipelineEvent[] = [];
    const out = await runPipeline(input("s1"), { sarvam: null, cache: memCache(), budget: open, books: books(), emit: (e) => void ev.push(e) });
    expect(out?.match.outcome).toBe("split");
    expect(out?.steps.map((s) => [s.step, s.basis, s.costMicros])).toEqual([["read", "recorded", 1_000_000], ["check", "rules", 0], ["note", "rules", 0]]);
    expect(out?.note?.local).toContain("₹1,091.50");
    expect(ev.at(-1)).toMatchObject({ type: "done", totalCostMicros: 1_000_000 });
  });

  it("demo mode refuses an unknown upload with a clear reason", async () => {
    const ev: PipelineEvent[] = [];
    const out = await runPipeline(input("x", "f".repeat(64)), { sarvam: null, cache: memCache(), budget: open, books: books(), emit: (e) => void ev.push(e) });
    expect(out).toBeNull();
    expect(ev.at(-1)).toMatchObject({ type: "error", code: "live_needed" });
  });

  it("live mode measures the model's tokens, then serves the same file from cache for ₹0", async () => {
    const english = "Dear Shree Balaji Packaging, for PO-4471, as per GRN-0932, 50 nos short. ₹1,091.50 is on hold. ₹25,104.50 approved.";
    const s = fakeSarvam({ local: "नमस्ते", english });
    const cache = memCache();
    const a = await runPipeline(input("s1", "a".repeat(64)), { sarvam: s, cache, budget: open, books: books(), emit: () => {} });
    expect(a?.steps[0]).toMatchObject({ basis: "live", costMicros: 1_000_000 });
    expect(a?.steps[2]).toMatchObject({ basis: "live", costMicros: 27_000 }); // 1200×₹10/M + 600×₹25/M
    expect(a?.note?.by).toBe("model");
    const b = await runPipeline(input("s1", "a".repeat(64)), { sarvam: s, cache, budget: open, books: books(), emit: () => {} });
    expect(b?.steps[0]).toMatchObject({ basis: "cached", costMicros: 0 });
    expect(s.calls.extract).toBe(1);
  });

  it("falls back to the template when the model changes a number", async () => {
    const s = fakeSarvam({ local: "x", english: "We hold ₹1,000.00 for GRN-0932." });
    const out = await runPipeline(input("s1", "b".repeat(64)), { sarvam: s, cache: memCache(), budget: open, books: books(), emit: () => {} });
    expect(out?.note?.by).toBe("template");
    expect(out?.note?.english).toContain("₹1,091.50");
    expect(out?.steps[2]?.costMicros).toBe(27_000);
  });

  it("falls back to the template for ₹0 when the model is down", async () => {
    const out = await runPipeline(input("s1", "c".repeat(64)), { sarvam: fakeSarvam(null), cache: memCache(), budget: open, books: books(), emit: () => {} });
    expect(out?.note?.by).toBe("template");
    expect(out?.steps[2]?.costMicros).toBe(0);
  });

  it("skips the model entirely on a clean invoice", async () => {
    const s = fakeSarvam({ local: "", english: "" });
    s.extract = async () => structuredClone(fixtureById("s3")!.response);
    const out = await runPipeline(input("s3", "d".repeat(64)), { sarvam: s, cache: memCache(), budget: open, books: books(), emit: () => {} });
    expect(out?.match.outcome).toBe("auto_clear");
    expect(s.calls.chat).toBe(0);
    expect(out?.steps.reduce((t, x) => t + x.costMicros, 0)).toBe(1_000_000);
  });

  it("stops before calling Sarvam when the budget is spent", async () => {
    const s = fakeSarvam(null);
    const ev: PipelineEvent[] = [];
    const out = await runPipeline(input("s1", "e".repeat(64)), { sarvam: s, cache: memCache(), budget: { reserve: async () => "budget spent" }, books: books(), emit: (e) => void ev.push(e) });
    expect(out).toBeNull();
    expect(s.calls.extract).toBe(0);
    expect(ev.at(-1)).toMatchObject({ type: "error", code: "budget" });
  });
});

describe("sarvam client", () => {
  it("submits an extract job, polls, and fetches results with the subscription header", async () => {
    const seen: { url: string; key: string | null; idem: string | null; method: string }[] = [];
    let polls = 0;
    const fake = (async (url: string, init: RequestInit) => {
      const h = new Headers(init.headers);
      seen.push({ url, key: h.get("api-subscription-key"), idem: h.get("idempotency-key"), method: init.method ?? "GET" });
      const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url.endsWith("/job/extract")) {
        const form = init.body as FormData;
        expect(JSON.parse(String(form.get("schema"))).type).toBe("object");
        expect(form.get("language")).toBe("hi-IN");
        return new Response(JSON.stringify({ job_id: "j1", status: "pending", run_id: "r" }), { status: 201 });
      }
      if (url.endsWith("/status")) return ok({ job_id: "j1", status: ++polls < 2 ? "running" : "completed", usage: {} });
      if (url.endsWith("/results")) return ok(fixtureById("s1")!.response);
      return new Response("nope", { status: 404 });
    }) as unknown as typeof fetch;
    const c = sarvamClient("test-key", { fetch: fake, pollMs: 1 });
    const r = await c.extract(new Blob(["%PDF"]), "a.pdf", "hi-IN", "idem-1");
    expect(r.result.invoice_number).toBe("INV/26-27/0871");
    expect(seen.every((s) => s.key === "test-key")).toBe(true);
    expect(seen[0]).toMatchObject({ method: "POST", idem: "idem-1" });
    expect(seen.map((s) => s.url.replace("https://api.sarvam.ai", ""))).toEqual(["/doc-ai/v1/job/extract", "/doc-ai/v1/job/j1/status", "/doc-ai/v1/job/j1/status", "/doc-ai/v1/job/j1/results"]);
  });

  it("surfaces Sarvam's error detail", async () => {
    const fake = (async () => new Response(JSON.stringify({ title: "Unauthorized", detail: "Missing or invalid API key", status: 401 }), { status: 401 })) as unknown as typeof fetch;
    await expect(sarvamClient("bad", { fetch: fake }).extract(new Blob(["x"]), "a.pdf", null, "k")).rejects.toThrow("Missing or invalid API key");
  });
});
