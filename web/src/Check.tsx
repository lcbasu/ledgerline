import { Fragment } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { matchInvoice } from "../../src/core/match";
import { formatCost, formatPaise, formatQty } from "../../src/core/money";
import { NOTE_LANGUAGES, TEMPLATE_LANGUAGES, templateNote, type NoteDraft } from "../../src/core/notes";
import type { StepCost, StepKind } from "../../src/core/pricing";
import { applyEdits, sandboxBooks } from "../../src/core/sandbox";
import type { Books, Field, Invoice, MatchResult } from "../../src/core/types";
import { demoBooks } from "../../src/data/books";
import { SAMPLES } from "../../src/samples";
import { decide, getCheck, redraftNote, type AuditEntry, type CheckDetail } from "./api";
import { DocView } from "./DocView";
import { docFor, useRun, type StepView } from "./store";
import { Caret, OutcomeChip, secs, StateChip, timeOf } from "./ui";

import { roi, ROI_DEFAULTS } from "../../src/core/pricing";
const MANUAL_COST = Math.round(roi(ROI_DEFAULTS).manualCostPerInvoice); // ₹ per invoice, estimate; derivation on the Costs page

interface Props { id: string; live: boolean; onChange: () => void }

export function CheckPage({ id, live, onChange }: Props) {
  const run = useRun();
  const [detail, setDetail] = useState<CheckDetail | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const isRun = id === "run" || (run?.checkId === id && run.status !== "error" && !detail);

  const load = () => getCheck(id).then(setDetail).catch((e) => setLoadErr(e.message));
  useEffect(() => { if (id !== "run") void load(); }, [id]);

  // Assemble one view model from a live run or a stored check.
  const v = useMemo(() => {
    if (isRun && run) {
      return {
        checkId: run.checkId, invoice: run.invoice, match: run.match, note: run.note ?? null, steps: run.steps,
        running: run.status === "running", error: run.error, docUrl: run.docUrl, docMime: run.docMime, filename: run.filename,
        decision: null as string | null, audit: [] as AuditEntry[], recorded: run.recorded, basis: run.steps.read.cost?.basis, totalMicros: run.totalMicros,
      };
    }
    if (!detail) return null;
    const sample = SAMPLES.find((s) => s.id === detail.sample);
    const local = docFor(detail.id);
    const steps = {} as Record<StepKind, StepView>;
    for (const k of ["read", "check", "note"] as StepKind[]) {
      const c = [...detail.steps].reverse().find((s) => s.step === k);
      steps[k] = c ? { state: c.units === "not needed" ? "skipped" : "done", cost: c } : { state: "idle" };
    }
    return {
      checkId: detail.id, invoice: detail.result.invoice, match: detail.result.match, note: detail.result.note, steps,
      running: false, error: undefined, docUrl: sample?.file ?? local?.url ?? null, docMime: sample?.mime ?? local?.mime ?? detail.mime, filename: detail.filename,
      decision: detail.decision, audit: detail.audit, recorded: detail.basis === "recorded", basis: detail.basis, totalMicros: detail.cost_micros,
    };
  }, [isRun, run, detail]);

  const [hot, setHot] = useState<number | null>(null);
  const [whatIf, setWhatIf] = useState<{ books: Books; po: string } | null>(null);
  useEffect(() => setWhatIf(null), [id]);

  if (loadErr) return <div class="page"><div class="err">{loadErr}</div></div>;
  if (!v) return <div class="page"><div class="empty">Loading…</div></div>;

  const baseBooks = (m: MatchResult): Books => demoBooks(m.exceptions.some((e) => e.code === "duplicate") && v.invoice
    ? [{ supplierGstin: v.invoice.supplierGstin.value ?? "", invoiceNumber: v.invoice.invoiceNumber.value ?? "", at: new Date().toISOString() }] : []);
  const match = v.match && v.invoice && whatIf ? matchInvoice(v.invoice, whatIf.books) : v.match;

  return (
    <div class="page">
      <div class="grid">
        <div class="paperwrap">
          <DocView url={v.docUrl} mime={v.docMime} citations={match?.citations ?? []} active={hot} onHover={setHot} scanning={v.running && v.steps.read.state !== "done"} />
          <div class="docfoot">
            <span>{v.filename}{v.invoice ? ` · ${v.invoice.pages} page${v.invoice.pages === 1 ? "" : "s"} · read as ${v.invoice.language}` : ""}</span>
            {v.basis === "recorded" && <span title="No Sarvam key is set yet, so this sample replays a stored response in Sarvam's exact format. Costs show the list price a live call would cost.">Demo replay</span>}
          </div>
        </div>

        <div class="col">
          {v.error && <div class={v.error.code === "live_needed" || v.error.code === "budget" ? "hint" : "err"}>{v.error.message}</div>}

          {match && v.invoice ? (
            <>
              <MatchCard m={match} hot={hot} setHot={setHot} />
              <DecisionCard
                key={`${v.checkId}-${whatIf ? "w" : "o"}`}
                m={match} inv={v.invoice} checkId={v.checkId} decided={v.decision} whatIf={Boolean(whatIf)} live={live}
                note={whatIf ? templateNote(match, v.invoice, demoBooks().buyerName) : v.note}
                onDecided={() => { void load(); onChange(); }}
              />
              <WhatIf inv={v.invoice} m={v.match!} base={baseBooks(v.match!)} active={whatIf} set={setWhatIf} />
            </>
          ) : (
            !v.error && <SkeletonMatch />
          )}

          <CostCard steps={v.steps} running={v.running} totalMicros={v.totalMicros} skipped={v.steps.note.state === "skipped"} />
          {v.invoice && <FieldsCard inv={v.invoice} />}
          {!isRun && <AuditCard log={v.audit} />}
        </div>
      </div>
    </div>
  );
}

function SkeletonMatch() {
  return (
    <div class="card">
      <div class="hd"><h3>Three-way match</h3><span class="s">waiting for the reading</span></div>
      <div class="pad muted">Purchase order, goods receipt and invoice are compared as soon as Sarvam returns the fields.</div>
    </div>
  );
}

function MatchCard({ m, hot, setHot }: { m: MatchResult; hot: number | null; setHot: (n: number | null) => void }) {
  const needs = m.checks.filter((c) => c.state === "warn" || c.state === "fail").length;
  return (
    <div class="card">
      <div class="hd">
        <h3>Three-way match</h3>
        <span class="s">{[m.poNumber ?? "no PO", ...(m.grnNumbers.length ? m.grnNumbers : ["no GRN"]), "this invoice"].join(" · ")}</span>
        <span class="ml">{needs ? <span class="chip warn">{needs} {needs === 1 ? "line needs" : "lines need"} you</span> : <span class="chip ok">All clear</span>}</span>
      </div>
      <div class="tbl">
        <table class="m match">
          <thead><tr><th>Check</th><th>Ordered (PO)</th><th>Received (GRN)</th><th>Billed</th><th></th></tr></thead>
          <tbody>
            {m.checks.map((c) => {
              const wide = c.po === "" && c.grn === "";
              return (
                <tr key={c.id} class={`${c.state === "warn" ? "flag" : c.state === "fail" ? "stop" : ""} ${c.cite && hot === c.cite ? "hot" : ""}`}
                  onMouseEnter={() => c.cite && setHot(c.cite)} onMouseLeave={() => setHot(null)}>
                  <td>{c.cite ? <span class={`cite ${c.state === "ok" || c.state === "info" ? "" : "w"}`}>{c.cite}</span> : null}{c.label}</td>
                  {wide ? <td colSpan={3} class="wide">{c.invoice}</td> : (<><td>{c.po}</td><td>{c.state === "warn" && c.code === "short_received" ? <b>{c.grn}</b> : c.grn}</td><td>{c.invoice}</td></>)}
                  <td class="r"><StateChip s={c.state}>{c.verdict}</StateChip></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DecisionCard({ m, inv, note, checkId, decided, whatIf, live, onDecided }: {
  m: MatchResult; inv: Invoice; note: NoteDraft | null; checkId: string | null; decided: string | null; whatIf: boolean; live: boolean; onDecided: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(decided);
  useEffect(() => setDone(decided), [decided]);
  const act = async (action: string) => {
    if (!checkId || whatIf) return;
    setBusy(true); setErr(null);
    try { await decide(checkId, action); setDone(action); onDecided(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const reasons = m.exceptions;
  const DONE: Record<string, string> = {
    approve_split: `Approved: ${formatPaise(m.payNowPaise)} queued for payment, ${formatPaise(m.holdPaise)} held`,
    approve_pay: `Approved: ${formatPaise(m.invoiceTotalPaise)} queued for payment`,
    hold: `Held: ${formatPaise(m.invoiceTotalPaise)} not paid`,
    reject: "Rejected and returned to the supplier",
  };

  return (
    <div class="card">
      <div class="dec">
        <div style={{ display: "flex", gap: "34px", flexWrap: "wrap" }}>
          <div><div class="lbl">{m.outcome === "auto_clear" ? "Cleared for the payment run" : "Pay now"}</div><div class="big">{formatPaise(m.payNowPaise)}</div></div>
          {m.holdPaise > 0 && (
            <div><div class="lbl">{m.payNowPaise > 0 ? "Hold until fixed" : "Hold all"}</div><div class="big" style={{ color: m.payNowPaise > 0 ? "var(--amber)" : "var(--red)" }}>{formatPaise(m.holdPaise)}</div></div>
          )}
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <OutcomeChip o={m.outcome} />
          {!done && !whatIf && checkId && (
            <>
              {m.outcome === "split" && <><button class="btn sec" disabled={busy} onClick={() => act("hold")}>Hold all</button><button class="btn" disabled={busy} onClick={() => act("approve_split")}>Approve split</button></>}
              {m.outcome === "auto_clear" && <><button class="btn sec" disabled={busy} onClick={() => act("hold")}>Hold</button><button class="btn" disabled={busy} onClick={() => act("approve_pay")}>Confirm payment</button></>}
              {m.outcome === "hold" && <><button class="btn sec" disabled={busy} onClick={() => act("reject")}>Reject</button><button class="btn warnb" disabled={busy} onClick={() => act("hold")}>Confirm hold</button></>}
              {m.outcome === "review" && <><button class="btn sec" disabled={busy} onClick={() => act("hold")}>Hold</button><button class="btn" disabled={busy || m.payNowPaise === 0} onClick={() => act(m.holdPaise ? "approve_split" : "approve_pay")}>Approve after review</button></>}
            </>
          )}
        </div>
      </div>
      {reasons.length > 0 ? (
        <ul class="reasons">
          {reasons.map((e, i) => (
            <li key={i}><span class={`dot ${["duplicate", "bank_changed", "wrong_tax_type", "gstin_invalid"].includes(e.code) ? "f" : e.code === "low_confidence" ? "i" : ""}`} />
              <span>{e.reason}{e.holdPaise > 0 && m.payNowPaise > 0 ? <b> · {formatPaise(e.holdPaise)}</b> : null}</span></li>
          ))}
        </ul>
      ) : (
        <p class="sum">Ordered, received and billed agree; GST head and arithmetic are right; the supplier filed it in GSTR-2B. No model was called after reading.</p>
      )}
      {whatIf && <p class="sum"><b>What-if:</b> rules re-ran in your browser on your edits, ₹0. Nothing is saved.</p>}
      {note && <NoteBlock m={m} inv={inv} initial={note} checkId={checkId} whatIf={whatIf} live={live} />}
      {err && <div class="err" style={{ margin: "0 16px 14px" }}>{err}</div>}
      {done && !whatIf && <div class={`decided ${done === "hold" || done === "reject" ? "h" : ""}`}>✓ {DONE[done] ?? done}</div>}
    </div>
  );
}

function NoteBlock({ m, inv, initial, checkId, whatIf, live }: { m: MatchResult; inv: Invoice; initial: NoteDraft; checkId: string | null; whatIf: boolean; live: boolean }) {
  const [draft, setDraft] = useState<NoteDraft>(initial);
  const [view, setView] = useState<"local" | "english">(initial.language === "en-IN" ? "english" : "local");
  const [text, setText] = useState(view === "local" ? initial.local : initial.english);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [cost, setCost] = useState<StepCost | null>(null);
  const buyer = demoBooks().buyerName;

  useEffect(() => { setText(view === "local" ? draft.local : draft.english); }, [draft, view]);

  const switchLang = async (lang: string) => {
    setMsg(null);
    if ((TEMPLATE_LANGUAGES as readonly string[]).includes(lang) && !(live && checkId && !whatIf)) {
      setDraft(templateNote(m, inv, buyer, lang)); setCost(null); setView(lang === "en-IN" ? "english" : "local"); return;
    }
    if (!checkId || whatIf) return;
    setBusy(true);
    try { const r = await redraftNote(checkId, lang); setDraft(r.note); setCost(r.cost); setView(lang === "en-IN" ? "english" : "local"); }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const approve = async () => {
    if (!checkId || whatIf) return;
    setBusy(true);
    try { await decide(checkId, "note_approved", { note: text, language: view === "local" ? draft.language : "en-IN" }); setMsg("Approved and logged. Sending stays with you: this demo never emails suppliers."); }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const langs = live && !whatIf ? Object.keys(NOTE_LANGUAGES) : [...TEMPLATE_LANGUAGES];

  return (
    <div class="note">
      <div class="tabs" role="group" aria-label="Note language">
        <span class="muted" style={{ marginRight: "6px", fontSize: "12px" }}>Draft to supplier, sent only after you approve</span>
        <span class="ml" />
        {draft.language !== "en-IN" && (
          <button aria-pressed={view === "local"} onClick={() => setView("local")}>{NOTE_LANGUAGES[draft.language]}</button>
        )}
        <button aria-pressed={view === "english"} onClick={() => setView("english")}>English</button>
        <select aria-label="Draft in another language" disabled={busy} value="" onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v) void switchLang(v); }}
          style={{ padding: "3px 6px", borderRadius: "6px", border: "1px solid var(--rule)", background: "#fff", fontSize: "12px" }}>
          <option value="">Other language…</option>
          {langs.filter((l) => l !== draft.language).map((l) => <option key={l} value={l}>{NOTE_LANGUAGES[l]}</option>)}
        </select>
      </div>
      <textarea class="notetext" lang={view === "local" ? draft.language.slice(0, 2) : "en"} value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} aria-label="Supplier note" />
      <div class="noteby">
        <span>{busy ? "Drafting with Sarvam 105B…" : draft.by === "model" ? `Drafted by Sarvam 105B${cost ? ` · ${formatCost(cost.costMicros)}` : ""} · every amount checked against the facts` : "Written from rules, ₹0 · amounts copied from the checks"}</span>
        {!whatIf && checkId && <button class="btn sec" disabled={busy} onClick={approve}>Approve note</button>}
      </div>
      {msg && <div class="noteby" style={{ color: "var(--green)" }}>{msg}</div>}
    </div>
  );
}

function WhatIf({ inv, m, base, active, set }: { inv: Invoice; m: MatchResult; base: Books; active: { books: Books; po: string } | null; set: (x: { books: Books; po: string } | null) => void }) {
  const unknown = !m.poNumber;
  const books = active?.books ?? (unknown ? null : base);
  const po = active?.po ?? m.poNumber;
  const poRow = books?.purchaseOrders.find((p) => p.number === po);
  const grn = books?.goodsReceipts.filter((g) => g.poNumber === po) ?? [];
  const recv = (sku: string) => grn.reduce((s, g) => s + g.lines.filter((l) => l.sku === sku).reduce((a, l) => a + l.received, 0), 0);
  const edit = (sku: string, patch: { received?: number; rate?: number }) => {
    if (!books || !po) return;
    set({ books: applyEdits(books, po, [{ sku, ...patch }]), po });
  };
  return (
    <details class="card" open={Boolean(active)}>
      <summary><div class="hd"><Caret /><h3>What if?</h3><span class="s">change the books, re-run the rules in your browser, ₹0</span>
        {active && <button class="ml link" onClick={(e) => { e.preventDefault(); set(null); }}>Reset</button>}</div></summary>
      <div class="whatif">
        {unknown && !active ? (
          <>
            <p class="muted">This invoice is not in the demo books (no matching PO). Build a test PO and goods receipt from what was read, then change quantities to see how Ledgerline reacts.</p>
            <div><button class="btn sec" onClick={() => { const b = sandboxBooks(inv, base); set({ books: b, po: b.purchaseOrders.at(-1)!.number }); }}>Build a test PO and GRN</button></div>
          </>
        ) : poRow ? (
          poRow.lines.map((l) => (
            <div key={l.sku} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <b style={{ fontWeight: 600 }}>{l.description}</b>
              <label>Received on the GRN ({l.unit}) <input type="number" min={0} value={recv(l.sku)} onChange={(e) => edit(l.sku, { received: Number((e.target as HTMLInputElement).value) })} /></label>
              <label>PO rate (₹) <input type="number" min={0} step="0.01" value={l.rate} onChange={(e) => edit(l.sku, { rate: Number((e.target as HTMLInputElement).value) })} /></label>
            </div>
          ))
        ) : <p class="muted">No purchase order to edit.</p>}
      </div>
    </details>
  );
}

const BASIS: Record<string, string> = { live: "measured", cached: "cached · no call", recorded: "list price · demo", rules: "" };

function CostCard({ steps, running, totalMicros, skipped }: { steps: Record<StepKind, StepView>; running: boolean; totalMicros: number; skipped: boolean }) {
  const [, tick] = useState(0);
  useEffect(() => { if (!running) return; const t = setInterval(() => tick((n) => n + 1), 100); return () => clearInterval(t); }, [running]);
  const rows: [StepKind, string, string][] = [["read", "1 · Read", "Sarvam Vision extract"], ["check", "2 · Match", "Rules + GSTR-2B"], ["note", "3 · Draft", "Sarvam 105B, exceptions only"]];
  const ms = (Object.values(steps) as StepView[]).reduce((s, x) => s + (x.cost?.ms ?? 0), 0);
  const total = Math.max(totalMicros, 1);
  const colour: Record<StepKind, string> = { read: "#2D4A73", check: "#1F5C3F", note: "#9A5F07" };
  const anyRecorded = steps.read.cost?.basis === "recorded";
  return (
    <div class="card">
      <div class="hd">
        <h3>What this invoice cost to check</h3>
        <span class="s">{running ? "measuring…" : anyRecorded ? "at Sarvam list price, 21 Dec 2026" : `measured, ${secs(ms)} end to end`}</span>
        <span class="ml big" style={{ fontSize: "22px" }} aria-live="polite">{formatCost(totalMicros)}</span>
      </div>
      <div class="route">
        {rows.map(([k, label, what]) => {
          const s = steps[k];
          const live = s.state === "running" && s.startedAt ? performance.now() - s.startedAt : null;
          return (
            <div key={k} class={`st ${s.state === "running" ? "run" : s.state === "idle" ? "idle" : ""}`}>
              <div class="k">{label}</div>
              <div class="v" title={s.cost?.label ?? what}>{s.cost?.vendor === "Template" ? "Template, no model" : what}</div>
              <div class={`c ${!s.cost?.costMicros ? "z" : ""}`}>{s.cost ? formatCost(s.cost.costMicros) : s.state === "running" ? "…" : "–"}</div>
              <div class="u">
                {s.state === "skipped" ? "skipped: nothing to fix" : s.cost ? <>{s.cost.units}{s.cost.ms ? ` · ${secs(s.cost.ms)}` : ""}{BASIS[s.cost.basis] ? <span class="basis">{BASIS[s.cost.basis]}</span> : null}</> : live !== null ? secs(Math.round(live)) : ""}
              </div>
            </div>
          );
        })}
      </div>
      <div class="bar" aria-hidden="true">
        {rows.map(([k]) => <span key={k} style={{ width: `${((steps[k].cost?.costMicros ?? 0) / total) * 100}%`, background: colour[k] }} />)}
      </div>
      <div class="vs">
        <span>{skipped ? "Clean invoice: step 3 skipped, no model call" : "Clean invoices skip step 3"}</span>
        <span>Manual check, est. <b>₹{MANUAL_COST}</b> per invoice · <a class="link" href="#/costs">how</a></span>
      </div>
    </div>
  );
}

const FIELD_ROWS: [string, (i: Invoice) => Field<unknown>][] = [
  ["Supplier", (i) => i.supplierName], ["Supplier GSTIN", (i) => i.supplierGstin], ["Buyer GSTIN", (i) => i.buyerGstin],
  ["Invoice no.", (i) => i.invoiceNumber], ["Date", (i) => i.invoiceDate], ["PO no.", (i) => i.poNumber],
  ["Taxable", (i) => i.taxableTotal], ["CGST", (i) => i.cgst], ["SGST", (i) => i.sgst], ["IGST", (i) => i.igst], ["Total", (i) => i.grandTotal],
  ["Bank IFSC", (i) => i.bankIfsc],
];

function FieldsCard({ inv }: { inv: Invoice }) {
  const rows: [string, Field<unknown>][] = [
    ...FIELD_ROWS.map(([k, f]) => [k, f(inv)] as [string, Field<unknown>]),
    ...inv.lines.flatMap((l, i) => [[`Line ${i + 1}`, l.description], [`Line ${i + 1} qty × rate`, { value: `${formatQty(l.quantity.value ?? 0)} × ₹${l.rate.value ?? "?"} @ ${l.gstRate.value ?? "?"}%`, confidence: Math.min(l.quantity.confidence, l.rate.confidence), source: l.quantity.source }]] as [string, Field<unknown>][]),
  ];
  const low = rows.filter(([, f]) => f.value !== null && f.confidence < 0.8).length;
  return (
    <details class="card">
      <summary><div class="hd"><Caret /><h3>Fields read</h3><span class="s">{rows.length} values with confidence{low ? `, ${low} low` : ""}</span></div></summary>
      <div class="fields">
        {rows.map(([k, f]) => (
          <Fragment key={k}>
            <div class="k">{k}</div>
            <div class="v">{f.value === null || f.value === "" ? <span class="muted">not printed</span> : String(f.value)}</div>
            <div><span class={`conf ${f.confidence < 0.8 ? "lo" : ""}`}><span><b style={{ width: `${Math.round(f.confidence * 100)}%` }} /></span>{Math.round(f.confidence * 100)}%</span></div>
          </Fragment>
        ))}
      </div>
    </details>
  );
}

const ACTION: Record<string, string> = {
  read: "read the invoice", matched: "ran the three-way match", note_drafted: "drafted a supplier note", auto_cleared: "auto-cleared it",
  approve_split: "approved the split", approve_pay: "approved payment", hold: "put it on hold", reject: "rejected it", note_approved: "approved the supplier note",
};

function AuditCard({ log }: { log: AuditEntry[] }) {
  return (
    <details class="card">
      <summary><div class="hd"><Caret /><h3>Audit log</h3><span class="s">{log.length} entries, append-only</span></div></summary>
      <ul class="log">
        {log.map((a, i) => {
          const d = a.detail ?? {};
          const extra = a.action === "read" ? ` · ${String(d.basis)} · ${formatCost(Number(d.costMicros ?? 0))}`
            : a.action === "matched" ? ` · ${String(d.outcome)}${(d.exceptions as string[] | undefined)?.length ? ` (${(d.exceptions as string[]).join(", ")})` : ""}`
            : a.action === "note_drafted" ? ` · ${String(d.language)} · ${String(d.by)}`
            : d.payNowPaise !== undefined ? ` · pay ${formatPaise(Number(d.payNowPaise))}` : "";
          return <li key={i}><time>{timeOf(a.at)}</time><span><b>{a.actor === "you" ? "You" : "Ledgerline"}</b> {ACTION[a.action] ?? a.action}<span class="muted">{extra}</span></span></li>;
        })}
      </ul>
    </details>
  );
}
