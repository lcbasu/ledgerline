import { useEffect, useState } from "preact/hooks";
import type { NoteDraft } from "../../src/core/notes";
import type { StepCost, StepKind } from "../../src/core/pricing";
import type { Invoice, MatchResult } from "../../src/core/types";
import { runCheck, type StreamEvent } from "./api";

export interface StepView { state: "idle" | "running" | "done" | "skipped"; cost?: StepCost; detail?: string; startedAt?: number }
export interface RunState {
  status: "running" | "done" | "error";
  checkId: string | null;
  live: boolean;
  filename: string;
  docUrl: string;
  docMime: string;
  sample: string | null;
  steps: Record<StepKind, StepView>;
  invoice?: Invoice;
  match?: MatchResult;
  note?: NoteDraft | null;
  recorded?: boolean;
  error?: { code: string; message: string };
  totalMicros: number;
  ms: number;
  startedAt: number;
}

type L = () => void;
let current: RunState | null = null;
const listeners = new Set<L>();
const emit = () => listeners.forEach((l) => l());

/** Original documents stay in this tab only; nothing is uploaded for storage. */
const docs = new Map<string, { url: string; mime: string }>();
export const docFor = (checkId: string) => docs.get(checkId) ?? null;

export function useRun(): RunState | null {
  const [, set] = useState(0);
  useEffect(() => { const l = () => set((n) => n + 1); listeners.add(l); return () => void listeners.delete(l); }, []);
  return current;
}

export const currentRun = () => current;

const fresh = (): Record<StepKind, StepView> => ({ read: { state: "idle" }, check: { state: "idle" }, note: { state: "idle" } });

export async function startRun(opts: { file?: File | Blob; filename: string; mime: string; docUrl: string; sample?: string; language: string }, onSaved: (id: string) => void) {
  current = { status: "running", checkId: null, live: false, filename: opts.filename, docUrl: opts.docUrl, docMime: opts.mime, sample: opts.sample ?? null, steps: fresh(), totalMicros: 0, ms: 0, startedAt: performance.now() };
  emit();
  const fd = new FormData();
  if (opts.sample) fd.append("sample", opts.sample);
  else if (opts.file) fd.append("file", opts.file, opts.filename);
  fd.append("language", opts.language);
  try {
    for await (const e of runCheck(fd)) apply(e, onSaved);
  } catch (err) {
    const e = err as { code?: string; message?: string };
    current = { ...current!, status: "error", error: { code: e.code ?? "network", message: e.message ?? "Network error" } };
    emit();
  }
}

function apply(e: StreamEvent, onSaved: (id: string) => void) {
  if (!current) return;
  const s = { ...current, steps: { ...current.steps } };
  switch (e.type) {
    case "start": s.checkId = e.checkId; s.live = e.live; break;
    case "step":
      if (e.state === "running") s.steps[e.step] = { state: "running", detail: e.detail, startedAt: performance.now() };
      else { s.steps[e.step] = { state: e.state, cost: e.cost, detail: "detail" in e ? e.detail : undefined }; s.totalMicros += e.cost.costMicros; }
      break;
    case "extracted": s.invoice = e.invoice; s.recorded = e.recorded; break;
    case "matched": s.match = e.match; break;
    case "note": s.note = e.note; break;
    case "done": s.status = "done"; s.ms = e.ms; s.totalMicros = e.totalCostMicros; break;
    case "error": s.status = "error"; s.error = { code: e.code, message: e.message }; break;
    case "saved": docs.set(e.checkId, { url: s.docUrl, mime: s.docMime }); s.checkId = e.checkId; current = s; emit(); onSaved(e.checkId); return;
  }
  current = s;
  emit();
}

export function clearRun() { current = null; emit(); }
