import { fixtureBySha } from "./adapters/fixtures";
import { SarvamError, type SarvamClient } from "./adapters/sarvam";
import { matchInvoice } from "./core/match";
import { toInvoice, type SarvamExtractResult } from "./core/normalise";
import { NOTE_RESPONSE_FORMAT, noteKeepsFacts, noteLanguageFor, notePrompt, supplierExceptions, templateNote, type NoteDraft } from "./core/notes";
import { extractCost, llmCost, type StepCost } from "./core/pricing";
import type { Books, Invoice, MatchResult } from "./core/types";

export type PipelineEvent =
  | { type: "step"; step: StepCost["step"]; state: "running"; detail: string }
  | { type: "step"; step: StepCost["step"]; state: "done"; cost: StepCost }
  | { type: "step"; step: StepCost["step"]; state: "skipped"; detail: string; cost: StepCost }
  | { type: "extracted"; invoice: Invoice; fixture: string | null; recorded: boolean }
  | { type: "matched"; match: MatchResult }
  | { type: "note"; note: NoteDraft }
  | { type: "done"; totalCostMicros: number; ms: number; steps: StepCost[] }
  | { type: "error"; code: string; message: string };

export interface ExtractCache {
  get(sha: string, language: string): Promise<SarvamExtractResult | null>;
  put(sha: string, language: string, res: SarvamExtractResult): Promise<void>;
}

export interface Budget {
  /** Reserve pages before a live call; returns a reason string when refused. */
  reserve(pages: number): Promise<string | null>;
}

export interface PipelineInput {
  file: Blob;
  filename: string;
  sha256: string;
  language: string | null; // null = let Sarvam detect (Indic OCR)
  estimatedPages: number;
}

export interface PipelineDeps {
  sarvam: SarvamClient | null;
  cache: ExtractCache;
  budget: Budget;
  books: Books;
  emit: (e: PipelineEvent) => void | Promise<void>;
  now?: () => number;
}

export async function runPipeline(input: PipelineInput, deps: PipelineDeps): Promise<{ invoice: Invoice; match: MatchResult; note: NoteDraft | null; steps: StepCost[] } | null> {
  const now = deps.now ?? (() => Date.now());
  const t0 = now();
  const steps: StepCost[] = [];
  const emit = deps.emit;
  const lang = input.language ?? "auto";

  // 1 · Read with Sarvam Document AI (or the cache, or a demo fixture)
  await emit({ type: "step", step: "read", state: "running", detail: "Reading with Sarvam Vision" });
  let res: SarvamExtractResult | null = await deps.cache.get(input.sha256, lang);
  let basis: StepCost["basis"] = "cached";
  const fixture = fixtureBySha(input.sha256);
  const tRead = now();
  if (!res) {
    if (deps.sarvam) {
      const refused = await deps.budget.reserve(input.estimatedPages);
      if (refused) { await emit({ type: "error", code: "budget", message: refused }); return null; }
      try {
        res = await deps.sarvam.extract(input.file, input.filename, input.language, `${input.sha256}:${lang}`);
        basis = "live";
        await deps.cache.put(input.sha256, lang, res);
      } catch (e) {
        const err = e as SarvamError;
        await emit({ type: "error", code: err.code ?? "sarvam", message: err.message || "Sarvam call failed" });
        return null;
      }
    } else if (fixture) {
      res = fixture.response;
      basis = "recorded";
    } else {
      await emit({ type: "error", code: "live_needed", message: "Live reading switches on once the Sarvam API key is set. Until then, try one of the four sample invoices." });
      return null;
    }
  }
  const pages = res.usage?.pages_succeeded ?? res.usage?.pages_total ?? 1;
  const readMs = basis === "recorded" ? 0 : now() - tRead;
  const readCost: StepCost = {
    step: "read", label: "Sarvam Document AI extract", vendor: "Sarvam Vision",
    units: `${pages} page${pages === 1 ? "" : "s"}`,
    costMicros: basis === "cached" ? 0 : extractCost(pages),
    ms: readMs, basis,
  };
  steps.push(readCost);
  await emit({ type: "step", step: "read", state: "done", cost: readCost });
  const invoice = toInvoice(res, input.language ?? fixture?.language ?? "indic");
  await emit({ type: "extracted", invoice, fixture: fixture?.id ?? null, recorded: fixture?.recorded ?? false });

  // 2 · Rules: three-way match, GST, GSTR-2B, vendor master. No model call, ₹0.
  const tMatch = now();
  const match = matchInvoice(invoice, deps.books);
  const checkCost: StepCost = { step: "check", label: "Three-way match + GST rules", vendor: "Ledgerline rules", units: `${match.checks.length} checks`, costMicros: 0, ms: now() - tMatch, basis: "rules" };
  steps.push(checkCost);
  await emit({ type: "step", step: "check", state: "done", cost: checkCost });
  await emit({ type: "matched", match });

  // 3 · Supplier note, only when the supplier has to act
  let note: NoteDraft | null = null;
  if (!supplierExceptions(match).length) {
    const skip: StepCost = { step: "note", label: "Supplier note", vendor: "Sarvam 105B", units: "not needed", costMicros: 0, ms: 0, basis: "rules" };
    steps.push(skip);
    await emit({ type: "step", step: "note", state: "skipped", detail: "Nothing for the supplier to fix", cost: skip });
  } else {
    const language = noteLanguageFor(match, invoice);
    await emit({ type: "step", step: "note", state: "running", detail: `Drafting a note in ${language}` });
    const r = await draftNote(match, invoice, deps.books.buyerName, language, deps.sarvam, now);
    note = r.note;
    steps.push(r.cost);
    await emit({ type: "step", step: "note", state: "done", cost: r.cost });
    await emit({ type: "note", note });
  }

  await emit({ type: "done", totalCostMicros: steps.reduce((s, x) => s + x.costMicros, 0), ms: now() - t0, steps });
  return { invoice, match, note, steps };
}

export async function draftNote(
  match: MatchResult, invoice: Invoice, buyer: string, language: string, sarvam: SarvamClient | null, now: () => number = () => Date.now(),
): Promise<{ note: NoteDraft; cost: StepCost }> {
  const t = now();
  if (sarvam) {
    try {
      const { text, usage } = await sarvam.chat(notePrompt(match, invoice, buyer, language), NOTE_RESPONSE_FORMAT);
      const parsed = JSON.parse(text.replace(/^```(json)?|```$/g, "").trim()) as { local?: string; english?: string };
      const cost: StepCost = {
        step: "note", label: "Supplier note", vendor: "Sarvam 105B",
        units: `${usage.prompt_tokens} in · ${usage.completion_tokens} out tokens`,
        costMicros: llmCost(usage.prompt_tokens, usage.completion_tokens, usage.cached_tokens), ms: now() - t, basis: "live",
      };
      if (parsed.local && parsed.english && noteKeepsFacts(match, parsed.english)) {
        return { note: { language, local: parsed.local, english: parsed.english, by: "model" }, cost };
      }
      // The model changed or dropped a number: pay for the call, but use the rule-written note.
      return { note: templateNote(match, invoice, buyer, language), cost: { ...cost, label: "Supplier note (model draft failed the facts check; template used)" } };
    } catch {
      /* fall through to the template */
    }
  }
  return {
    note: templateNote(match, invoice, buyer, language),
    cost: { step: "note", label: "Supplier note", vendor: "Template", units: "rule-written, no model call", costMicros: 0, ms: now() - t, basis: "rules" },
  };
}
