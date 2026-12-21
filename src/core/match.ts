import { checkGstin, normaliseGstin, stateCodeOf, STATES } from "./gstin";
import { formatPaise, formatQty, formatRate, toPaise } from "./money";
import type {
  Books, Check, Citation, Exception, ExceptionCode, Field, GoodsReceipt, Invoice, InvoiceLine,
  MatchResult, Outcome, PurchaseOrder, PurchaseOrderLine, Source,
} from "./types";

/** Fields below this confidence go to a person before money moves. */
export const CONFIDENCE_FLOOR = 0.8;
/** Rate tolerance before a variance is raised (0.5%). */
export const RATE_TOLERANCE = 0.005;
/** Rupee tolerance for tax and total arithmetic (GST round-off is up to ₹1). */
export const ROUNDING_PAISE = 100;
const STALE_DAYS = 180;

/** Exceptions that stop the whole payment, not just part of it. */
const BLOCKING: ExceptionCode[] = [
  "gstin_invalid", "buyer_gstin_mismatch", "no_po", "supplier_not_on_po", "wrong_tax_type",
  "duplicate", "bank_changed", "unknown_vendor", "future_date",
];

export const normaliseRef = (s: string | null | undefined): string =>
  (s ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^(PONO|PONUMBER|PO)(?=\d)/, "PO");

const words = (s: string): Set<string> =>
  new Set(s.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length > 1));

function similarity(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / Math.max(x.size, y.size);
}

/** "Corrugated box 5-ply 18x12x10" → "Corrugated box 5-ply": table labels stay one line. */
const shortName = (s: string): string => s.split(/[\s,]+/).filter(Boolean).slice(0, 3).join(" ");

const num = (f: Field<number>): number => (typeof f.value === "number" && Number.isFinite(f.value) ? f.value : 0);
const str = (f: Field<string>): string => (f.value ?? "").trim();

/** GSTR-2B for month M is generated on the 14th of M+1. */
export function gstr2bReadyOn(invoiceDate: string): string | null {
  const m = /^(\d{4})-(\d{2})/.exec(invoiceDate);
  if (!m) return null;
  let y = Number(m[1]), mo = Number(m[2]) + 1;
  if (mo === 13) { mo = 1; y++; }
  return `${y}-${String(mo).padStart(2, "0")}-14`;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

const monthName = (ym: string): string => {
  const [y, m] = ym.split("-");
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[Number(m) - 1] ?? m} ${y}`;
};

interface LinePair {
  inv: InvoiceLine;
  index: number;
  po: PurchaseOrderLine | null;
}

function pairLines(lines: InvoiceLine[], po: PurchaseOrder): LinePair[] {
  const used = new Set<number>();
  const pairs: LinePair[] = lines.map((inv, index) => {
    let best = -1, bestScore = 0;
    po.lines.forEach((pl, j) => {
      if (used.has(j)) return;
      let s = 0;
      const hsn = str(inv.hsn).replace(/\D/g, "");
      if (hsn && pl.hsn && (hsn.startsWith(pl.hsn) || pl.hsn.startsWith(hsn))) s += 2;
      s += 2 * similarity(`${str(inv.description)}`, `${pl.description} ${pl.sku}`);
      const rate = num(inv.rate);
      if (rate > 0 && Math.abs(rate - pl.rate) / pl.rate < 0.1) s += 0.5;
      if (s > bestScore) { bestScore = s; best = j; }
    });
    if (best >= 0 && bestScore >= 1) { used.add(best); return { inv, index, po: po.lines[best]! }; }
    return { inv, index, po: null };
  });
  // Same number of lines and nothing matched by content: fall back to order.
  if (pairs.every((p) => !p.po) && lines.length === po.lines.length) {
    return pairs.map((p, i) => ({ ...p, po: po.lines[i]! }));
  }
  return pairs;
}

function receivedFor(sku: string, grns: GoodsReceipt[]): number {
  let n = 0;
  for (const g of grns) for (const l of g.lines) if (l.sku === sku) n += l.received - l.rejected;
  return n;
}

export function matchInvoice(inv: Invoice, books: Books): MatchResult {
  const checks: Check[] = [];
  const exceptions: Exception[] = [];
  const citations: Citation[] = [];
  const warnFields = new Set<string>();
  const add = (e: Exception, fields: string[] = []) => { exceptions.push(e); fields.forEach((f) => warnFields.add(f)); };

  const supplierGstin = normaliseGstin(str(inv.supplierGstin));
  const buyerGstin = normaliseGstin(str(inv.buyerGstin));
  const invoiceNo = str(inv.invoiceNumber);
  const total = toPaise(num(inv.grandTotal));
  const vendor = books.vendors.find((v) => v.gstin === supplierGstin) ?? null;
  const supplierLabel = vendor?.name ?? (str(inv.supplierName) || "Supplier");

  // 1 · Reading confidence
  const keyFields: [string, string, Field<unknown>][] = [
    ["supplierGstin", "Supplier GSTIN", inv.supplierGstin],
    ["invoiceNumber", "Invoice number", inv.invoiceNumber],
    ["grandTotal", "Invoice total", inv.grandTotal],
    ...inv.lines.flatMap((l, i): [string, string, Field<unknown>][] => [
      [`lines.${i}.quantity`, `Line ${i + 1} quantity`, l.quantity],
      [`lines.${i}.rate`, `Line ${i + 1} rate`, l.rate],
    ]),
  ];
  const unsure = keyFields.filter(([, , f]) => f.value !== null && f.confidence < CONFIDENCE_FLOOR);
  const missing = keyFields.filter(([, , f]) => f.value === null || f.value === "");
  if (unsure.length || missing.length) {
    const names = [...unsure, ...missing].map(([, label]) => label);
    add({
      code: "low_confidence",
      reason: `Check ${names.length === 1 ? "this value" : "these values"} by eye: ${names.join(", ")}. The reading is ${missing.length ? "missing or " : ""}below ${Math.round(CONFIDENCE_FLOOR * 100)}% confidence.`,
      holdPaise: 0, facts: { fields: names.join(", ") }, supplierAction: false,
    }, [...unsure, ...missing].map(([k]) => k));
  }

  // 2 · Supplier GSTIN, vendor master, buyer
  const g = checkGstin(supplierGstin);
  if (!g.valid) {
    add({ code: "gstin_invalid", reason: `Supplier GSTIN ${supplierGstin || "(blank)"} is not valid: ${g.reason}. ITC cannot be claimed on it.`, holdPaise: total, facts: { gstin: supplierGstin }, supplierAction: true }, ["supplierGstin"]);
  }
  if (!vendor) {
    add({ code: "unknown_vendor", reason: `${supplierLabel} (${supplierGstin || "no GSTIN"}) is not in the vendor master. Onboard the vendor before paying.`, holdPaise: total, facts: {}, supplierAction: false }, ["supplierName"]);
  }
  const buyerOk = books.buyerGstins.includes(buyerGstin);
  if (!buyerOk) {
    add({ code: "buyer_gstin_mismatch", reason: buyerGstin ? `Billed to GSTIN ${buyerGstin}, which is not one of ${books.buyerName}'s registrations.` : `The buyer GSTIN is not printed, so ITC cannot be claimed.`, holdPaise: total, facts: { buyerGstin }, supplierAction: true }, ["buyerGstin"]);
  }

  // 3 · Duplicate
  const dup = books.booked.find((b) => b.supplierGstin === supplierGstin && normaliseRef(b.invoiceNumber) === normaliseRef(invoiceNo));
  if (dup && invoiceNo) {
    add({ code: "duplicate", reason: `Invoice ${invoiceNo} from this supplier was already booked on ${dup.at.slice(0, 10)}. Paying again would be a duplicate payment.`, holdPaise: total, facts: { invoiceNo, bookedOn: dup.at.slice(0, 10) }, supplierAction: false }, ["invoiceNumber"]);
  }

  // 4 · Purchase order and goods receipts
  const poRef = normaliseRef(str(inv.poNumber));
  let po: PurchaseOrder | null = books.purchaseOrders.find((p) => normaliseRef(p.number) === poRef && poRef) ?? null;
  if (!po) {
    const open = books.purchaseOrders.filter((p) => p.supplierGstin === supplierGstin);
    if (open.length === 1) po = open[0]!;
  }
  const grns = po ? books.goodsReceipts.filter((r) => r.poNumber === po!.number) : [];
  if (!po) {
    add({ code: "no_po", reason: poRef ? `PO ${str(inv.poNumber)} quoted on the invoice is not in the books.` : `No PO number is printed and no open PO exists for this supplier.`, holdPaise: total, facts: { po: str(inv.poNumber) }, supplierAction: true }, ["poNumber"]);
  } else if (po.supplierGstin !== supplierGstin) {
    add({ code: "supplier_not_on_po", reason: `${po.number} was raised on a different supplier (${po.supplierGstin}).`, holdPaise: total, facts: { po: po.number }, supplierAction: false }, ["supplierGstin"]);
  }

  // 5 · Line by line: what we ordered, what arrived, what was billed
  let payableTaxable = 0; // paise
  let payableTax = 0; // paise
  const intra = stateCodeOf(supplierGstin) === stateCodeOf(buyerGstin) && supplierGstin.length >= 2 && buyerGstin.length >= 2;
  if (po) {
    for (const p of pairLines(inv.lines, po)) {
      const i = p.index;
      const qty = num(p.inv.quantity), rate = num(p.inv.rate);
      const gst = num(p.inv.gstRate) || p.po?.gstRate || 0;
      const label = str(p.inv.description) || p.po?.description || `Line ${i + 1}`;
      const short = p.po?.description ?? label;
      const tag = shortName(short);
      if (!p.po) {
        const hold = toPaise(qty * rate * (1 + gst / 100));
        add({ code: "line_not_on_po", reason: `"${label}" is billed but is not on ${po.number}.`, holdPaise: hold, facts: { item: label, po: po.number }, supplierAction: true }, [`lines.${i}.quantity`]);
        checks.push({ id: `qty-${i}`, label: `Quantity, ${label}`, cite: null, po: "not ordered", grn: "–", invoice: formatQty(qty), state: "fail", verdict: "Not on PO", code: "line_not_on_po" });
        continue;
      }
      const ordered = p.po.quantity;
      const received = receivedFor(p.po.sku, grns);
      const payQty = Math.max(0, Math.min(qty, ordered, received));
      const payRate = rate > 0 && rate <= p.po.rate * (1 + RATE_TOLERANCE) ? rate : p.po.rate;
      payableTaxable += toPaise(payQty * payRate);
      payableTax += toPaise(payQty * payRate * gst / 100);

      // Quantity
      if (qty > ordered) {
        const hold = toPaise((qty - ordered) * rate * (1 + gst / 100));
        add({ code: "qty_above_po", reason: `${formatQty(qty)} ${short} billed, but ${po.number} ordered only ${formatQty(ordered)}.`, holdPaise: hold, facts: { item: short, billed: qty, ordered, po: po.number, unit: p.po.unit }, supplierAction: true }, [`lines.${i}.quantity`]);
      }
      if (qty > received) {
        const gap = qty - received;
        const hold = toPaise(gap * Math.min(rate, p.po.rate) * (1 + gst / 100));
        const grnList = grns.map((r) => r.number).join(", ") || "no GRN";
        add({ code: "short_received", reason: received === 0 ? `Nothing received yet against ${po.number}; ${formatQty(qty)} billed.` : `${formatQty(gap)} ${p.po.unit} short: ${grnList} shows ${formatQty(received)} received, ${formatQty(qty)} billed.`, holdPaise: hold, facts: { item: short, billed: qty, received, short: gap, grn: grnList, po: po.number, unit: p.po.unit, hold: formatPaise(hold) }, supplierAction: true }, [`lines.${i}.quantity`]);
      }
      const qtyState = qty > ordered || qty > received ? "warn" : "ok";
      checks.push({
        id: `qty-${i}`, label: `Quantity, ${tag}`, cite: null, po: formatQty(ordered), grn: grns.length ? formatQty(received) : "none", invoice: formatQty(qty),
        state: qtyState, verdict: qtyState === "ok" ? "Match" : qty > received ? `${formatQty(qty - received)} short` : `${formatQty(qty - ordered)} over PO`,
        code: qty > received ? "short_received" : qty > ordered ? "qty_above_po" : undefined,
      });

      // Rate
      if (rate > p.po.rate * (1 + RATE_TOLERANCE)) {
        const billable = Math.min(qty, ordered);
        const hold = toPaise((rate - p.po.rate) * billable * (1 + gst / 100));
        add({ code: "rate_above_po", reason: `${short} billed at ₹${rate.toFixed(2)}, PO rate is ₹${p.po.rate.toFixed(2)}: ${formatPaise(hold)} over on ${formatQty(billable)} ${p.po.unit}.`, holdPaise: hold, facts: { item: short, billedRate: rate.toFixed(2), poRate: p.po.rate.toFixed(2), po: po.number, qty: billable, unit: p.po.unit, hold: formatPaise(hold) }, supplierAction: true }, [`lines.${i}.rate`]);
      }
      const rateOk = !(rate > p.po.rate * (1 + RATE_TOLERANCE));
      checks.push({ id: `rate-${i}`, label: `Rate, ${tag}`, cite: null, po: formatRate(p.po.rate), grn: "–", invoice: formatRate(rate), state: rateOk ? "ok" : "warn", verdict: rateOk ? "Match" : `₹${(rate - p.po.rate).toFixed(2)} over`, code: rateOk ? undefined : "rate_above_po" });

      // GST rate per line
      const invGst = num(p.inv.gstRate);
      if (invGst && invGst !== p.po.gstRate) {
        add({ code: "tax_rate_mismatch", reason: `${short} taxed at ${invGst}%, PO says ${p.po.gstRate}%.`, holdPaise: 0, facts: { item: short, billed: invGst, po: p.po.gstRate }, supplierAction: true }, [`lines.${i}.gstRate`]);
      }
    }
  }

  // 6 · Tax type and arithmetic
  const cg = toPaise(num(inv.cgst)), sg = toPaise(num(inv.sgst)), ig = toPaise(num(inv.igst));
  const taxCharged = cg + sg + ig;
  const taxable = toPaise(num(inv.taxableTotal)) || inv.lines.reduce((s, l) => s + toPaise(num(l.taxableValue) || num(l.quantity) * num(l.rate)), 0);
  const taxExpected = inv.lines.reduce((s, l) => s + toPaise((num(l.taxableValue) || num(l.quantity) * num(l.rate)) * num(l.gstRate) / 100), 0);
  const sState = STATES[stateCodeOf(supplierGstin)] ?? "unknown state", bState = STATES[stateCodeOf(buyerGstin)] ?? "unknown state";
  let taxVerdict = "Match", taxState: Check["state"] = "ok", taxCode: ExceptionCode | undefined;
  if (supplierGstin && buyerGstin) {
    const wrongType = intra ? ig > 0 : cg + sg > 0;
    if (wrongType) {
      taxVerdict = "Wrong tax head"; taxState = "fail"; taxCode = "wrong_tax_type";
      add({ code: "wrong_tax_type", reason: intra
        ? `Supplier and buyer are both in ${sState}, so CGST + SGST applies, but IGST was charged. ITC on a wrong tax head is not claimable: ask for a corrected invoice.`
        : `Supplier is in ${sState} and the buyer unit in ${bState}, so IGST applies, but CGST + SGST was charged. ITC on a wrong tax head is not claimable: ask for a corrected invoice.`,
        holdPaise: total, facts: { supplierState: sState, buyerState: bState, expected: intra ? "CGST + SGST" : "IGST", charged: intra ? "IGST" : "CGST + SGST", tax: formatPaise(taxCharged) }, supplierAction: true }, ["cgst", "sgst", "igst"]);
    }
  }
  if (taxExpected && Math.abs(taxCharged - taxExpected) > ROUNDING_PAISE) {
    if (taxState === "ok") { taxState = "warn"; taxVerdict = `${formatPaise(Math.abs(taxCharged - taxExpected))} off`; taxCode = "tax_arithmetic"; }
    add({ code: "tax_arithmetic", reason: `Tax charged ${formatPaise(taxCharged)}, but the line rates add up to ${formatPaise(taxExpected)}.`, holdPaise: Math.max(0, taxCharged - taxExpected), facts: { charged: formatPaise(taxCharged), expected: formatPaise(taxExpected) }, supplierAction: true }, ["cgst", "sgst", "igst"]);
  }
  checks.push({
    id: "tax", label: `Tax, ${intra ? "intra-state" : "inter-state"}${taxExpected && taxable ? ` ${Math.round((taxExpected / taxable) * 100)}%` : ""}`, cite: null,
    po: intra ? "CGST+SGST" : "IGST", grn: "–", invoice: formatPaise(taxCharged), state: taxState, verdict: taxVerdict, code: taxCode,
  });
  if (total && Math.abs(taxable + taxCharged - total) > ROUNDING_PAISE) {
    add({ code: "total_arithmetic", reason: `Taxable ${formatPaise(taxable)} + tax ${formatPaise(taxCharged)} = ${formatPaise(taxable + taxCharged)}, but the invoice total says ${formatPaise(total)}.`, holdPaise: Math.max(0, total - taxable - taxCharged), facts: { total: formatPaise(total), sum: formatPaise(taxable + taxCharged) }, supplierAction: true }, ["grandTotal"]);
  }

  // 7 · GSTR-2B: will the ITC on this invoice be allowed?
  const date = str(inv.invoiceDate);
  const ready = gstr2bReadyOn(date);
  let itcState: Check["state"] = "info", itcText: string;
  if (!ready) itcText = "Invoice date unreadable, cannot place it in a GSTR-2B period";
  else if (books.today < ready) itcText = `GSTR-2B for ${monthName(date.slice(0, 7))} is out on ${ready.slice(8)} ${monthName(ready.slice(0, 7))}; check again then`;
  else {
    const hit = books.gstr2b.find((e) => e.supplierGstin === supplierGstin && normaliseRef(e.invoiceNumber) === normaliseRef(invoiceNo));
    if (hit) { itcState = "ok"; itcText = `Filed for ${monthName(hit.period)} · invoice present · ITC claimable`; }
    else {
      itcState = "warn";
      itcText = `Not in GSTR-2B for ${monthName(date.slice(0, 7))} · ITC not claimable yet`;
      add({ code: "not_in_gstr2b", reason: `The supplier has not reported this invoice in GSTR-1, so it is missing from GSTR-2B for ${monthName(date.slice(0, 7))}. Hold the GST until it appears (Rule 36(4)).`, holdPaise: taxCharged, facts: { period: monthName(date.slice(0, 7)), tax: formatPaise(taxCharged), invoiceNo }, supplierAction: true }, ["supplierGstin"]);
    }
  }
  checks.push({ id: "gstr2b", label: "Supplier GSTIN in GSTR-2B", cite: null, po: "", grn: "", invoice: itcText, state: itcState, verdict: itcState === "ok" ? "Safe" : itcState === "warn" ? "ITC at risk" : "Pending" });

  // 8 · Vendor master: bank account and duplicates
  const ifsc = str(inv.bankIfsc).toUpperCase(), last4 = str(inv.bankAccountLast4).replace(/\D/g, "").slice(-4);
  let bankText: string, bankState: Check["state"] = "ok";
  if (vendor && ((ifsc && ifsc !== vendor.bankIfsc) || (last4 && last4 !== vendor.bankAccountLast4))) {
    bankState = "fail";
    bankText = `Bank on invoice (${ifsc || "?"} ···${last4 || "?"}) differs from master (${vendor.bankIfsc} ···${vendor.bankAccountLast4})`;
    add({ code: "bank_changed", reason: `The bank account printed on the invoice is not the one in the vendor master. Confirm by calling the supplier on the number in the master, never the one on the invoice.`, holdPaise: total, facts: {}, supplierAction: false }, ["bankIfsc", "bankAccountLast4"]);
  } else if (vendor) {
    bankText = `Unchanged since ${monthName(vendor.bankChangedOn.slice(0, 7))}${dup ? "" : " · no duplicate invoice number"}`;
    if (dup) { bankState = "fail"; bankText += " · duplicate invoice number"; }
  } else { bankState = "warn"; bankText = "Vendor not in master"; }
  checks.push({ id: "vendor", label: "Vendor master, bank account", cite: null, po: "", grn: "", invoice: bankText, state: bankState, verdict: bankState === "ok" ? "Safe" : bankState === "fail" ? "Stop" : "Unknown" });

  // 9 · Dates
  if (date && books.today && date > books.today) {
    add({ code: "future_date", reason: `Invoice is dated ${date}, after today.`, holdPaise: total, facts: { date }, supplierAction: true }, ["invoiceDate"]);
  } else if (date && books.today && daysBetween(date, books.today) > STALE_DAYS) {
    add({ code: "stale_invoice", reason: `Invoice is ${daysBetween(date, books.today)} days old; MSME suppliers must be paid within 45 days.`, holdPaise: 0, facts: { date }, supplierAction: false }, ["invoiceDate"]);
  }

  // 10 · Money: pay what was ordered, received and priced right; hold the rest
  const blocking = exceptions.some((e) => BLOCKING.includes(e.code));
  let payNow = po ? payableTaxable + payableTax : 0;
  if (exceptions.some((e) => e.code === "not_in_gstr2b")) payNow -= payableTax;
  if (exceptions.some((e) => e.code === "tax_arithmetic" || e.code === "tax_rate_mismatch")) payNow = Math.min(payNow, payableTaxable + Math.min(payableTax, taxCharged));
  if (blocking) payNow = 0;
  payNow = Math.max(0, Math.min(payNow, total));
  const hold = Math.max(0, total - payNow);

  const needsEyes = exceptions.some((e) => e.code === "low_confidence");
  let outcome: Outcome;
  if (!exceptions.length) outcome = "auto_clear";
  else if (exceptions.every((e) => e.code === "low_confidence" || e.code === "stale_invoice")) outcome = "review";
  else if (payNow > 0 && hold > 0) outcome = needsEyes ? "review" : "split";
  else if (payNow === 0) outcome = "hold";
  else outcome = "review";

  // 11 · Citation markers on the document
  let n = 0;
  const cite = (field: string, label: string, f: Field<unknown>): number | null => {
    if (!f.source) return null;
    n += 1;
    citations.push({ n, field, label, source: f.source as Source, tone: warnFields.has(field) ? "warn" : "ok" });
    return n;
  };
  const cName = cite("supplierName", "Supplier", inv.supplierName);
  const cGstin = cite("supplierGstin", "Supplier GSTIN", inv.supplierGstin);
  inv.lines.forEach((l, i) => {
    const cq = cite(`lines.${i}.quantity`, `Line ${i + 1} quantity`, l.quantity);
    const cr = cite(`lines.${i}.rate`, `Line ${i + 1} rate`, l.rate);
    const q = checks.find((c) => c.id === `qty-${i}`); if (q) q.cite = cq;
    const r = checks.find((c) => c.id === `rate-${i}`); if (r) r.cite = cr;
  });
  const taxField = intra || !ig ? (cg ? inv.cgst : inv.igst) : inv.igst;
  const cTax = cite(cg ? "cgst" : "igst", "Tax", taxField);
  if (cg && sg && inv.sgst.source) citations.push({ n: cTax ?? 0, field: "sgst", label: "Tax", source: inv.sgst.source, tone: warnFields.has("sgst") ? "warn" : "ok" });
  cite("grandTotal", "Invoice total", inv.grandTotal);
  const tc = checks.find((c) => c.id === "tax"); if (tc) tc.cite = cTax;
  const gc = checks.find((c) => c.id === "gstr2b"); if (gc) gc.cite = cGstin;
  const vc = checks.find((c) => c.id === "vendor"); if (vc) vc.cite = cName;

  const holdReasons = exceptions.filter((e) => e.code !== "low_confidence");
  const summary =
    outcome === "auto_clear" ? "Every check passed. Cleared for payment with no model call beyond reading."
    : outcome === "split" ? `Pay ${formatPaise(payNow)} now; hold ${formatPaise(hold)}: ${holdReasons.map((e) => e.reason).join(" ")}`
    : outcome === "hold" ? `Hold all ${formatPaise(total)}: ${holdReasons[0]?.reason ?? ""}`
    : `A person should look first: ${exceptions[0]?.reason ?? ""}`;

  return {
    poNumber: po?.number ?? null,
    grnNumbers: grns.map((r) => r.number),
    checks, exceptions, citations, outcome,
    invoiceTotalPaise: total, payNowPaise: payNow, holdPaise: hold, summary, vendor,
  };
}
