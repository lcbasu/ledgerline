/**
 * Thin Sarvam client over fetch (runs in Cloudflare Workers and Node 20+).
 * Endpoints and fields from https://docs.sarvam.ai/openapi/apis.json (read 21 Dec 2026):
 *   POST /doc-ai/v1/job/extract (multipart: file, schema, language, mode) → { job_id, status, run_id }
 *   GET  /doc-ai/v1/job/{id}/status → { status, usage }    terminal: completed | partially_completed | failed | rejected
 *   GET  /doc-ai/v1/job/{id}/results → { type: "extract", result, annotations, usage }
 *   POST /v2/chat/completions (OpenAI-compatible) model "sarvam-105b"
 * Auth: header `api-subscription-key`.
 */
import { INVOICE_SCHEMA } from "../core/extract-schema";
import type { SarvamExtractResult } from "../core/normalise";

export const SARVAM_BASE = "https://api.sarvam.ai";

export class SarvamError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

export interface ChatUsage { prompt_tokens: number; completion_tokens: number; cached_tokens: number }

export interface SarvamClient {
  extract(file: Blob, filename: string, language: string | null, idempotencyKey: string, onStatus?: (s: string) => void): Promise<SarvamExtractResult>;
  chat(messages: { role: "system" | "user"; content: string }[], responseFormat: unknown): Promise<{ text: string; usage: ChatUsage }>;
}

type Fetch = typeof fetch;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function sarvamClient(apiKey: string, opts: { fetch?: Fetch; base?: string; pollMs?: number; timeoutMs?: number } = {}): SarvamClient {
  const f = opts.fetch ?? fetch;
  const base = opts.base ?? SARVAM_BASE;
  const pollMs = opts.pollMs ?? 1200;
  const timeoutMs = opts.timeoutMs ?? 90_000;

  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("api-subscription-key", apiKey);
    const res = await f(`${base}${path}`, { ...init, headers });
    const text = await res.text();
    let body: unknown = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    if (!res.ok) {
      const b = (body ?? {}) as { detail?: string; title?: string; code?: string; error?: { message?: string; code?: string } };
      const msg = b.detail ?? b.error?.message ?? b.title ?? `Sarvam ${res.status}`;
      throw new SarvamError(msg, res.status, b.code ?? b.error?.code);
    }
    return body as T;
  }

  return {
    async extract(file, filename, language, idempotencyKey, onStatus) {
      const form = new FormData();
      form.append("file", file, filename);
      form.append("schema", JSON.stringify(INVOICE_SCHEMA));
      form.append("mode", "basic");
      form.append("output_format", "json");
      if (language) form.append("language", language);
      const job = await call<{ job_id: string; status: string }>("/doc-ai/v1/job/extract", {
        method: "POST", body: form, headers: { "Idempotency-Key": idempotencyKey },
      });
      const started = Date.now();
      let status = job.status;
      onStatus?.(status);
      while (!["completed", "partially_completed", "failed", "rejected"].includes(status)) {
        if (Date.now() - started > timeoutMs) throw new SarvamError("Sarvam extraction timed out", 504);
        await sleep(pollMs);
        const s = await call<{ status: string }>(`/doc-ai/v1/job/${encodeURIComponent(job.job_id)}/status`);
        if (s.status !== status) onStatus?.(s.status);
        status = s.status;
      }
      if (status === "failed" || status === "rejected") throw new SarvamError(`Sarvam could not read this document (${status})`, 422, status);
      return call<SarvamExtractResult>(`/doc-ai/v1/job/${encodeURIComponent(job.job_id)}/results`);
    },

    async chat(messages, responseFormat) {
      const r = await call<{
        choices: { message: { content: string | null } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } | null };
      }>("/v2/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: "sarvam-105b", messages, temperature: 0.2, max_tokens: 1600, reasoning_effort: "low", response_format: responseFormat,
        }),
      });
      return {
        text: r.choices[0]?.message.content ?? "",
        usage: {
          prompt_tokens: r.usage?.prompt_tokens ?? 0,
          completion_tokens: r.usage?.completion_tokens ?? 0,
          cached_tokens: r.usage?.prompt_tokens_details?.cached_tokens ?? 0,
        },
      };
    },
  };
}
