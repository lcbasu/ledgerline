import { normaliseGstin } from "./gstin";
import { normaliseRef } from "./match";
import type { Books, Invoice } from "./types";

/**
 * For an invoice the demo books have never seen (a judge's own invoice): build a matching vendor,
 * PO and GRN from what was read, so every rule can run. The person then edits received quantities
 * or PO rates to see how Ledgerline reacts. Runs in the browser; no model call, ₹0.
 */
export function sandboxBooks(inv: Invoice, base: Books): Books {
  const gstin = normaliseGstin(inv.supplierGstin.value) || "29AAAAA0000A1Z5";
  const buyer = normaliseGstin(inv.buyerGstin.value);
  const po = inv.poNumber.value?.trim() || "PO-TEST-1";
  const sku = (i: number) => `TEST-${i + 1}`;
  const date = inv.invoiceDate.value ?? base.today;
  return {
    ...base,
    buyerGstins: buyer && !base.buyerGstins.includes(buyer) ? [...base.buyerGstins, buyer] : base.buyerGstins,
    vendors: base.vendors.some((v) => v.gstin === gstin) ? base.vendors : [
      ...base.vendors,
      {
        gstin, name: inv.supplierName.value ?? "Test supplier", noteLanguage: inv.language && inv.language !== "indic" ? inv.language : "en-IN",
        bankIfsc: inv.bankIfsc.value?.toUpperCase() ?? "", bankAccountLast4: (inv.bankAccountLast4.value ?? "").replace(/\D/g, "").slice(-4),
        bankChangedOn: "2025-01-01", msme: null, paymentTermsDays: 45,
      },
    ],
    purchaseOrders: [
      ...base.purchaseOrders.filter((p) => normaliseRef(p.number) !== normaliseRef(po)),
      {
        number: po, date, supplierGstin: gstin, buyerGstin: buyer,
        lines: inv.lines.map((l, i) => ({
          sku: sku(i), description: l.description.value ?? `Item ${i + 1}`, hsn: (l.hsn.value ?? "").replace(/\D/g, ""),
          quantity: l.quantity.value ?? 0, unit: l.unit.value ?? "nos", rate: l.rate.value ?? 0, gstRate: l.gstRate.value ?? 18,
        })),
      },
    ],
    goodsReceipts: [
      ...base.goodsReceipts.filter((g) => normaliseRef(g.poNumber) !== normaliseRef(po)),
      { number: "GRN-TEST-1", poNumber: po, date, lines: inv.lines.map((l, i) => ({ sku: sku(i), received: l.quantity.value ?? 0, rejected: 0 })) },
    ],
    gstr2b: [
      ...base.gstr2b,
      { supplierGstin: gstin, invoiceNumber: inv.invoiceNumber.value ?? "", invoiceDate: date, taxableValue: inv.taxableTotal.value ?? 0, tax: (inv.cgst.value ?? 0) + (inv.sgst.value ?? 0) + (inv.igst.value ?? 0), period: date.slice(0, 7) },
    ],
  };
}

/** Apply what-if edits: received quantity per GRN line and rate per PO line. */
export function applyEdits(books: Books, poNumber: string, edits: { sku: string; received?: number; rate?: number }[]): Books {
  return {
    ...books,
    purchaseOrders: books.purchaseOrders.map((p) => p.number !== poNumber ? p : {
      ...p, lines: p.lines.map((l) => { const e = edits.find((x) => x.sku === l.sku); return e?.rate !== undefined ? { ...l, rate: e.rate } : l; }),
    }),
    goodsReceipts: books.goodsReceipts.map((g) => g.poNumber !== poNumber ? g : {
      ...g, lines: g.lines.map((l) => { const e = edits.find((x) => x.sku === l.sku); return e?.received !== undefined ? { ...l, received: e.received } : l; }),
    }),
  };
}
