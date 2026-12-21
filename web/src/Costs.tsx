import { useState } from "preact/hooks";
import { formatCost, formatRupees0 } from "../../src/core/money";
import { PRICING, roi, ROI_DEFAULTS, type RoiInput } from "../../src/core/pricing";
import type { CheckRow, Totals } from "./api";

const pct = (n: number) => `${Math.round(n * 100)}%`;

export function Costs({ checks, totals }: { checks: CheckRow[] | null; totals: Totals | null }) {
  const [i, setI] = useState<RoiInput>(ROI_DEFAULTS);
  const r = roi(i);
  const n = totals?.invoices ?? 0;
  const avg = n ? totals!.costMicros / n : 0;
  const set = (k: keyof RoiInput) => (e: Event) => setI({ ...i, [k]: Number((e.target as HTMLInputElement).value) });
  const Slider = ({ k, label, min, max, step, fmt }: { k: keyof RoiInput; label: string; min: number; max: number; step: number; fmt: (v: number) => string }) => (
    <label><span>{label}<b>{fmt(i[k])}</b></span><input type="range" min={min} max={max} step={step} value={i[k]} onInput={set(k)} /></label>
  );

  return (
    <div class="page">
      <h1 class="title">What it costs</h1>
      <p class="lede">Measured per invoice in this browser, and modelled for a finance team. Every input is on screen; change it.</p>

      <div class="kpis">
        <div class="kpi"><div class="muted">Invoices checked here</div><div class="v">{n}</div><div class="s">{totals?.live ?? 0} live · {totals?.cached ?? 0} from cache</div></div>
        <div class="kpi"><div class="muted">Auto-cleared</div><div class="v">{n ? pct((totals!.autoCleared ?? 0) / n) : "–"}</div><div class="s">no person, no model after reading</div></div>
        <div class="kpi"><div class="muted">AI spend</div><div class="v">{formatCost(totals?.costMicros ?? 0)}</div><div class="s">Sarvam Document AI + 105B</div></div>
        <div class="kpi"><div class="muted">Per invoice</div><div class="v">{n ? formatCost(avg) : "–"}</div><div class="s">vs manual est. ₹{Math.round(r.manualCostPerInvoice)}</div></div>
      </div>

      <div class="sec-h"><h2>Return on 5,000 invoices a month</h2><span class="muted">Track 5's own test</span></div>
      <div class="card">
        <div class="roi">
          <div class="in">
            <Slider k="invoicesPerMonth" label="Invoices a month" min={500} max={50000} step={500} fmt={(v) => v.toLocaleString("en-IN")} />
            <Slider k="pagesPerInvoice" label="Pages per invoice" min={1} max={4} step={0.1} fmt={(v) => v.toFixed(1)} />
            <Slider k="exceptionShare" label="Invoices with an exception" min={0.05} max={0.6} step={0.005} fmt={pct} />
            <Slider k="hourlyCost" label="AP executive, loaded cost per hour (₹)" min={150} max={1000} step={10} fmt={(v) => `₹${v}`} />
            <Slider k="manualMinutesPerInvoice" label="Manual minutes per invoice" min={3} max={30} step={1} fmt={(v) => `${v} min`} />
            <Slider k="pricePerInvoice" label="Ledgerline price per invoice (₹)" min={2} max={20} step={0.5} fmt={(v) => `₹${v}`} />
          </div>
          <div class="out">
            <div class="row"><span>AI cost per invoice</span><b>₹{r.aiCostPerInvoice.toFixed(2)}</b></div>
            <div class="row"><span>AI cost per month</span><b>{formatRupees0(r.aiCostPerMonth)}</b></div>
            <div class="row"><span>Manual cost per invoice</span><b>₹{r.manualCostPerInvoice.toFixed(0)}</b></div>
            <div class="row"><span>Manual cost per month</span><b>{formatRupees0(r.manualCostPerMonth)}</b></div>
            <div class="row"><span>Customer saves per month, after our fee and exception review</span><b style={{ color: "var(--green)" }}>{formatRupees0(r.customerSavingPerMonth)}</b></div>
            <div class="row"><span>Hours freed per month</span><b>{Math.round(r.hoursSavedPerMonth).toLocaleString("en-IN")} h</b></div>
            <div class="row"><span>Our gross margin</span><b>{pct(r.grossMargin)}</b></div>
            <div class="row" style={{ borderBottom: 0 }}><span>Price ÷ AI cost</span><b style={{ color: r.costMultiple >= 2 ? "var(--green)" : "var(--red)" }}>{r.costMultiple.toFixed(1)}×</b></div>
          </div>
        </div>
        <p class="src">
          AI cost = pages × ₹{(PRICING.docAiExtractPerPage / 1e6).toFixed(2)} (Sarvam Document AI Extract) + exception share × note tokens ({i.noteTokensIn} in × ₹10/M + {i.noteTokensOut} out × ₹25/M, Sarvam 105B).
          Source: {PRICING.source}, {PRICING.plan}, read {PRICING.readOn}. Exception share default 22.5%: Ardent Partners, AP Metrics that Matter 2023.
          Manual cost = minutes × loaded hourly cost. Defaults are estimates: AP executive ≈ ₹3.9 lakh a year (AmbitionBox, Dec 2026) × 1.4 loading ÷ 1,600 working hours ≈ ₹341/hour; 6 minutes to pull PO and GRN, compare, check GST and key in. Replace with interview data. Exceptions still take a person about 3 minutes.
        </p>
      </div>

      <div class="sec-h"><h2>Every check, step by step</h2></div>
      <div class="card">
        {!checks?.length ? <div class="empty">Check an invoice and its cost lands here.</div> : (
          <div class="tbl"><table class="m">
            <thead><tr><th>Supplier</th><th>Invoice</th><th>How it was read</th><th class="r">Time</th><th class="r">Cost</th></tr></thead>
            <tbody>
              {checks.map((c) => (
                <tr key={c.id} class="click" onClick={() => (location.hash = `#/check/${c.id}`)}>
                  <td>{c.supplier ?? c.filename}</td><td>{c.invoice_number ?? "–"}</td>
                  <td class="muted">{c.basis === "live" ? "Live Sarvam call" : c.basis === "cached" ? "Cache hit, no call" : "Demo replay at list price"}</td>
                  <td class="r">{c.ms ? `${(c.ms / 1000).toFixed(1)} s` : "–"}</td><td class="r">{formatCost(c.cost_micros)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}
