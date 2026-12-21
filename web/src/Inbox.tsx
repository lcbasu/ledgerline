import { useRef, useState } from "preact/hooks";
import { formatCost, formatPaise } from "../../src/core/money";
import { SAMPLES } from "../../src/samples";
import type { CheckRow, Health } from "./api";
import { startRun } from "./store";
import { OutcomeChip, timeOf } from "./ui";

const LANGS: [string, string][] = [
  ["auto", "Language: detect"], ["hi-IN", "Hindi"], ["ta-IN", "Tamil"], ["en-IN", "English"], ["mr-IN", "Marathi"], ["kn-IN", "Kannada"],
  ["te-IN", "Telugu"], ["bn-IN", "Bengali"], ["gu-IN", "Gujarati"], ["ml-IN", "Malayalam"], ["pa-IN", "Punjabi"], ["od-IN", "Odia"], ["ur-IN", "Urdu"],
];
const ACCEPT = "application/pdf,image/png,image/jpeg,image/tiff";

/** Phone photos are often 4–12 MB; Sarvam bills per page, not per byte, so shrink before upload. */
async function shrink(file: File): Promise<File> {
  if (!/^image\/(jpeg|png)$/.test(file.type) || file.size < 2_500_000) return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.86));
  return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
}

export function Inbox({ checks, health, go, onChange }: { checks: CheckRow[] | null; health: Health | null; go: (h: string) => void; onChange: () => void }) {
  const [over, setOver] = useState(false);
  const [lang, setLang] = useState("auto");
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const live = Boolean(health?.live);

  const begin = async (file: File) => {
    setErr(null);
    if (!/pdf|png|jpe?g|tiff/i.test(file.type || file.name)) { setErr("Ledgerline reads PDF, PNG, JPG and TIFF invoices."); return; }
    if (file.size > 10 * 1024 * 1024) { setErr("Keep invoices under 10 MB."); return; }
    const f = await shrink(file);
    const url = URL.createObjectURL(f);
    go("#/check/run");
    void startRun({ file: f, filename: f.name, mime: f.type || "application/pdf", docUrl: url, language: lang }, (id) => { location.replace(`#/check/${id}`); onChange(); });
  };
  const sample = (id: string) => {
    const s = SAMPLES.find((x) => x.id === id)!;
    go("#/check/run");
    void startRun({ filename: s.file.split("/").pop()!, mime: s.mime, docUrl: s.file, sample: s.id, language: live ? s.language : "auto" }, (cid) => { location.replace(`#/check/${cid}`); onChange(); });
  };

  return (
    <div class="page">
      <h1 class="title">Every vendor invoice, checked. Every check, priced.</h1>
      <p class="lede">Drop an invoice in Hindi, Tamil, English or any Indian language, scanned or photographed. Sarvam reads it, Ledgerline matches it to the purchase order and goods receipt, checks GST, drafts the supplier note, and shows what each step cost in rupees.</p>

      <div class="grid" style={{ marginTop: "18px", gridTemplateColumns: "minmax(320px,1fr) minmax(320px,1fr)" }}>
        <div
          class={`drop ${over ? "over" : ""}`}
          role="button" tabIndex={0} aria-label="Upload an invoice"
          onClick={() => input.current?.click()}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer?.files[0]; if (f) void begin(f); }}
        >
          <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><rect x="9" y="5" width="22" height="30" rx="2.5" fill="#FFFEFB" stroke="#8C8574" stroke-width="1.5" /><path d="M14 13h12M14 18h12M14 23h7" stroke="#C9C0AC" stroke-width="1.5" stroke-linecap="round" /><circle cx="29" cy="29" r="7" fill="#1F5C3F" /><path d="M29 25.5v7M25.5 29h7" stroke="#fff" stroke-width="1.8" stroke-linecap="round" /></svg>
          <h2>Drop your own invoice</h2>
          <p>PDF or photo, up to {health?.limits.maxPagesPerInvoice ?? 4} pages. {live ? "Read live by Sarvam Document AI." : "Live reading switches on once the Sarvam key is set; the samples work now."}</p>
          <div class="row" onClick={(e) => e.stopPropagation()}>
            <select aria-label="Invoice language" value={lang} onChange={(e) => setLang((e.target as HTMLSelectElement).value)}>
              {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <button class="btn" onClick={() => input.current?.click()}>Choose file</button>
            <button class="btn sec" onClick={() => camera.current?.click()}>Take photo</button>
          </div>
          <input ref={input} type="file" accept={ACCEPT} class="sr" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void begin(f); (e.target as HTMLInputElement).value = ""; }} />
          <input ref={camera} type="file" accept="image/*" capture="environment" class="sr" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void begin(f); (e.target as HTMLInputElement).value = ""; }} />
        </div>

        <div class="card">
          <div class="hd"><h2>How a check runs</h2><span class="s">rules first, models only where they earn it</span></div>
          <table class="m how">
            <tbody>
              <tr><td><span class="cite">1</span>Read</td><td>Sarvam Vision extracts 19 fields with page boxes and confidence</td><td class="r num">₹1.00/page</td></tr>
              <tr><td><span class="cite">2</span>Match</td><td>PO · goods receipt · invoice, GST head and arithmetic, GSTR-2B, vendor bank, duplicates</td><td class="r num">₹0.00</td></tr>
              <tr><td><span class="cite w">3</span>Draft</td><td>Sarvam 105B writes the supplier note in their language, only when something is wrong</td><td class="r num">≈ ₹0.03</td></tr>
              <tr><td><span class="cite">4</span>Approve</td><td>You approve, split or hold. Every action lands in the audit log</td><td class="r num">₹0.00</td></tr>
            </tbody>
          </table>
          <p class="src">Prices: sarvam.ai/api-pricing, pay-as-you-go, read 21 Dec 2026. The same file is never paid for twice: results are cached by file hash.</p>
        </div>
      </div>
      {err && <div class="err" style={{ marginTop: "12px" }}>{err}</div>}

      <div class="sec-h"><h2>Or try a sample</h2><span class="muted">invented suppliers, real GST rules</span></div>
      <div class="samples">
        {SAMPLES.map((s) => (
          <button class="sample" key={s.id} onClick={() => sample(s.id)}>
            <div class="th" style={{ backgroundImage: `url(${s.thumb})` }} />
            <div class="b"><span class="t">{s.title}</span><span class="m">{s.supplier}</span><span class="m muted">{s.shows}</span></div>
          </button>
        ))}
      </div>

      <div class="sec-h"><h2>Checked in this browser</h2>{checks && checks.length > 0 && <span class="muted">{checks.length}</span>}</div>
      <div class="card">
        {!checks ? <div class="empty">Loading…</div> : checks.length === 0 ? <div class="empty">Nothing yet. Try a sample above.</div> : (
          <div class="tbl">
            <table class="m">
              <thead><tr><th>Time</th><th>Supplier</th><th>Invoice</th><th class="r">Total</th><th>Outcome</th><th>Decision</th><th class="r">AI cost</th></tr></thead>
              <tbody>
                {checks.map((c) => (
                  <tr key={c.id} class="click" onClick={() => go(`#/check/${c.id}`)}>
                    <td class="muted">{timeOf(c.created_at)}</td>
                    <td>{c.supplier ?? c.filename}</td>
                    <td>{c.invoice_number ?? "–"}</td>
                    <td class="r">{formatPaise(c.total_paise)}</td>
                    <td><OutcomeChip o={c.outcome} /></td>
                    <td class="muted">{c.decision ? c.decision.replace("_", " ") : c.outcome === "auto_clear" ? "in payment run" : "waiting on you"}</td>
                    <td class="r">{formatCost(c.cost_micros)}{c.basis === "cached" ? <span class="basis">cached</span> : c.basis === "recorded" ? <span class="basis">demo</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
