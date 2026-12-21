/** Where a value was read on the document: page and normalised box [x1, y1, x2, y2], 0..1. */
export interface Source {
  page: number;
  box: [number, number, number, number] | null;
}

/** A value read from the invoice, with the model's confidence and where it was printed. */
export interface Field<T> {
  value: T | null;
  confidence: number;
  source: Source | null;
}

export interface InvoiceLine {
  description: Field<string>;
  hsn: Field<string>;
  quantity: Field<number>;
  unit: Field<string>;
  rate: Field<number>;
  taxableValue: Field<number>;
  gstRate: Field<number>;
}

export interface Invoice {
  supplierName: Field<string>;
  supplierGstin: Field<string>;
  buyerName: Field<string>;
  buyerGstin: Field<string>;
  invoiceNumber: Field<string>;
  invoiceDate: Field<string>; // YYYY-MM-DD
  poNumber: Field<string>;
  lines: InvoiceLine[];
  taxableTotal: Field<number>;
  cgst: Field<number>;
  sgst: Field<number>;
  igst: Field<number>;
  grandTotal: Field<number>;
  bankIfsc: Field<string>;
  bankAccountLast4: Field<string>;
  language: string; // BCP-47 the document was read as, e.g. hi-IN
  pages: number;
}

export interface PurchaseOrderLine {
  sku: string;
  description: string;
  hsn: string;
  quantity: number;
  unit: string;
  rate: number; // ₹ per unit, before tax
  gstRate: number; // percent
}

export interface PurchaseOrder {
  number: string;
  date: string;
  supplierGstin: string;
  buyerGstin: string;
  lines: PurchaseOrderLine[];
}

export interface GoodsReceipt {
  number: string;
  poNumber: string;
  date: string;
  lines: { sku: string; received: number; rejected: number }[];
}

export interface Vendor {
  gstin: string;
  name: string;
  /** Language the supplier prefers for notes (BCP-47). */
  noteLanguage: string;
  bankIfsc: string;
  bankAccountLast4: string;
  bankChangedOn: string;
  msme: "micro" | "small" | "medium" | null;
  paymentTermsDays: number;
}

/** One row of the buyer's GSTR-2B (the supplier filed this invoice in GSTR-1). */
export interface Gstr2bEntry {
  supplierGstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  taxableValue: number;
  tax: number;
  period: string; // YYYY-MM
}

export interface Books {
  buyerName: string;
  buyerGstins: string[];
  purchaseOrders: PurchaseOrder[];
  goodsReceipts: GoodsReceipt[];
  vendors: Vendor[];
  gstr2b: Gstr2bEntry[];
  /** Invoices already booked: duplicate check. */
  booked: { supplierGstin: string; invoiceNumber: string; at: string }[];
  /** "Today" for date checks, YYYY-MM-DD. */
  today: string;
}

export type CheckState = "ok" | "warn" | "fail" | "info";

export type ExceptionCode =
  | "low_confidence"
  | "gstin_invalid"
  | "buyer_gstin_mismatch"
  | "no_po"
  | "supplier_not_on_po"
  | "line_not_on_po"
  | "short_received"
  | "qty_above_po"
  | "rate_above_po"
  | "wrong_tax_type"
  | "tax_rate_mismatch"
  | "tax_arithmetic"
  | "total_arithmetic"
  | "not_in_gstr2b"
  | "duplicate"
  | "bank_changed"
  | "unknown_vendor"
  | "future_date"
  | "stale_invoice";

export interface Check {
  id: string;
  label: string;
  /** Citation marker number on the document, if this check rests on a printed value. */
  cite: number | null;
  po: string;
  grn: string;
  invoice: string;
  state: CheckState;
  verdict: string;
  code?: ExceptionCode;
}

export interface Exception {
  code: ExceptionCode;
  /** Plain-language reason a person can act on. */
  reason: string;
  /** Money this exception holds back, in paise. */
  holdPaise: number;
  /** Facts the supplier note may quote. */
  facts: Record<string, string | number>;
  /** true when the supplier must act (a note is worth drafting). */
  supplierAction: boolean;
}

export interface Citation {
  n: number;
  field: string;
  label: string;
  source: Source;
  tone: "ok" | "warn";
}

export type Outcome = "auto_clear" | "split" | "hold" | "review";

export interface MatchResult {
  poNumber: string | null;
  grnNumbers: string[];
  checks: Check[];
  exceptions: Exception[];
  citations: Citation[];
  outcome: Outcome;
  invoiceTotalPaise: number;
  payNowPaise: number;
  holdPaise: number;
  /** Why the outcome is what it is, one line. */
  summary: string;
  vendor: Vendor | null;
}
