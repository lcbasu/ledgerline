import type { NoteDraft } from "../../src/core/notes";
import type { StepCost } from "../../src/core/pricing";
import type { Invoice, MatchResult } from "../../src/core/types";
import type { PipelineEvent } from "../../src/pipeline";

const KEY = "ledgerline.workspace";
export function workspace(): string {
  let w = localStorage.getItem(KEY);
  if (!w || !/^[a-z0-9-]{8,64}$/.test(w)) {
    w = crypto.randomUUID();
    localStorage.setItem(KEY, w);
  }
  return w;
}

const headers = (extra: Record<string, string> = {}) => ({ "x-workspace": workspace(), ...extra });

export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) { super(message); }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, headers: { ...headers(), ...(init.headers as Record<string, string> | undefined) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body?.error?.message ?? `Request failed (${res.status})`, body?.error?.code ?? "http", res.status);
  return body as T;
}

export interface Health { live: boolean; db: boolean; pricing: Record<string, string | number>; limits: { pagesPerDay: number; pagesPerVisitorPerDay: number; maxPagesPerInvoice: number } }
export const health = () => req<Health>("/api/health");

export interface CheckRow {
  id: string; created_at: string; filename: string; mime: string; sample: string | null; supplier: string | null; invoice_number: string | null;
  total_paise: number; pay_now_paise: number; hold_paise: number; outcome: MatchResult["outcome"]; decision: string | null; cost_micros: number; ms: number; basis: string;
}
export interface Totals { invoices: number; autoCleared: number; costMicros: number; ms: number; live: number; cached: number }
export const listChecks = () => req<{ checks: CheckRow[]; totals: Totals }>("/api/checks");

export interface AuditEntry { at: string; actor: string; action: string; detail: Record<string, unknown> | null }
export interface CheckDetail extends Omit<CheckRow, never> {
  steps: StepCost[];
  result: { invoice: Invoice; match: MatchResult; note: NoteDraft | null };
  audit: AuditEntry[];
}
export const getCheck = (id: string) => req<CheckDetail>(`/api/checks/${encodeURIComponent(id)}`);

export const decide = (id: string, action: string, extra: Record<string, unknown> = {}) =>
  req<{ ok: true; decision: string | null }>(`/api/checks/${encodeURIComponent(id)}/decision`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...extra }),
  });

export const redraftNote = (checkId: string, language: string) =>
  req<{ note: NoteDraft; cost: StepCost }>("/api/note", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ checkId, language }) });

export type StreamEvent = PipelineEvent
  | { type: "start"; checkId: string; live: boolean; pages: number; filename: string; mime: string; sample: string | null }
  | { type: "saved"; checkId: string };

/** POST /api/check and yield each NDJSON event as it arrives. */
export async function* runCheck(body: FormData, signal?: AbortSignal): AsyncGenerator<StreamEvent> {
  const res = await fetch("/api/check", { method: "POST", body, headers: headers(), signal });
  if (!res.ok || !res.body) {
    const b = await res.json().catch(() => ({}));
    throw new ApiError(b?.error?.message ?? `Upload failed (${res.status})`, b?.error?.code ?? "http", res.status);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) yield JSON.parse(line) as StreamEvent;
    }
  }
  if (buf.trim()) yield JSON.parse(buf) as StreamEvent;
}
