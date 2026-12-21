import type { Field, Invoice, InvoiceLine, Source } from "./types";

/** Shape of GET /doc-ai/v1/job/{id}/results for an extract job (docs.sarvam.ai/openapi/apis.json). */
export interface SarvamExtractResult {
  type?: "extract";
  job_id?: string;
  status?: string;
  usage?: { pages_total?: number; pages_processed?: number; pages_succeeded?: number; pages_failed?: number };
  result: Record<string, unknown>;
  annotations: Record<string, unknown>;
  version?: number;
}

interface Annot { confidence?: number; sources?: { page_num?: number; bbox_norm?: number[] }[] }

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

function annot(a: unknown): { confidence: number; source: Source | null } {
  if (!isObj(a)) return { confidence: 0, source: null };
  const an = a as Annot;
  const s = an.sources?.[0];
  const box = s?.bbox_norm && s.bbox_norm.length === 4 ? (s.bbox_norm.map(Number) as [number, number, number, number]) : null;
  return {
    confidence: typeof an.confidence === "number" ? an.confidence : 0,
    source: s ? { page: s.page_num ?? 1, box } : null,
  };
}

/** "1,200.00" / "₹ 26,196" / 1200 → number */
export function parseNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  // Devanagari, Tamil and other Indic digits to ASCII
  const ascii = v.replace(/[\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F]/g,
    (d) => String((d.codePointAt(0)! - 0x0966) % 16));
  const m = ascii.replace(/[,\s₹]|Rs\.?|INR/gi, "").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function numField(r: Record<string, unknown>, a: Record<string, unknown>, key: string): Field<number> {
  const raw = r[key];
  const value = raw === undefined || raw === null || raw === "" ? null : parseNumber(raw);
  return { value, ...annot(a[key]) };
}

function strField(r: Record<string, unknown>, a: Record<string, unknown>, key: string): Field<string> {
  const raw = r[key];
  const value = raw === undefined || raw === null || String(raw).trim() === "" ? null : String(raw).trim();
  return { value, ...annot(a[key]) };
}

/** "14-12-2026", "14/12/26", "2026-12-14" → "2026-12-14" */
export function normaliseDate(v: string | null): string | null {
  if (!v) return null;
  const s = v.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);
  if (m) {
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    return `${y}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  }
  return s;
}

export function toInvoice(res: SarvamExtractResult, language: string): Invoice {
  const r = isObj(res.result) ? res.result : {};
  const a = isObj(res.annotations) ? res.annotations : {};
  const rawLines = Array.isArray(r.line_items) ? r.line_items : [];
  const annLines = Array.isArray(a.line_items) ? a.line_items : [];
  const lines: InvoiceLine[] = rawLines.filter(isObj).map((l, i) => {
    const al = isObj(annLines[i]) ? (annLines[i] as Record<string, unknown>) : {};
    return {
      description: strField(l, al, "description"),
      hsn: strField(l, al, "hsn_sac"),
      quantity: numField(l, al, "quantity"),
      unit: strField(l, al, "unit"),
      rate: numField(l, al, "rate"),
      taxableValue: numField(l, al, "taxable_value"),
      gstRate: numField(l, al, "gst_rate"),
    };
  });
  const date = strField(r, a, "invoice_date");
  return {
    supplierName: strField(r, a, "supplier_name"),
    supplierGstin: strField(r, a, "supplier_gstin"),
    buyerName: strField(r, a, "buyer_name"),
    buyerGstin: strField(r, a, "buyer_gstin"),
    invoiceNumber: strField(r, a, "invoice_number"),
    invoiceDate: { ...date, value: normaliseDate(date.value) },
    poNumber: strField(r, a, "po_number"),
    lines,
    taxableTotal: numField(r, a, "taxable_total"),
    cgst: numField(r, a, "cgst_amount"),
    sgst: numField(r, a, "sgst_amount"),
    igst: numField(r, a, "igst_amount"),
    grandTotal: numField(r, a, "grand_total"),
    bankIfsc: strField(r, a, "bank_ifsc"),
    bankAccountLast4: strField(r, a, "bank_account_last4"),
    language,
    pages: res.usage?.pages_succeeded ?? res.usage?.pages_total ?? 1,
  };
}
