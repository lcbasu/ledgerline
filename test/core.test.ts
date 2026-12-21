import { fixtureById } from "../src/adapters/fixtures";
import { checkGstin, gstinCheckChar } from "../src/core/gstin";
import { gstr2bReadyOn, matchInvoice } from "../src/core/match";
import { normaliseDate, parseNumber, toInvoice } from "../src/core/normalise";
import { noteKeepsFacts, templateNote } from "../src/core/notes";
import { extractCost, llmCost, roi, ROI_DEFAULTS } from "../src/core/pricing";
import { demoBooks } from "../src/data/books";
import type { Books, Invoice } from "../src/core/types";

const books = (over: Partial<Books> = {}): Books => ({ ...demoBooks([], "2026-12-21"), ...over });
const inv = (id: string): Invoice => {
  const f = fixtureById(id)!;
  return toInvoice(structuredClone(f.response), f.language);
};

describe("GSTIN", () => {
  it("accepts valid GSTINs and computes the checksum", () => {
    for (const g of ["29AAKFS4821M1ZM", "33AHMPM5521R1ZT", "36AAFCD2290Q1Z6", "27AAJCS6408H1Z5", "29AAECN7314K1Z5"]) {
      expect(checkGstin(g).valid).toBe(true);
      expect(gstinCheckChar(g.slice(0, 14))).toBe(g[14]);
    }
  });
  it("rejects a wrong checksum, wrong length and unknown state", () => {
    expect(checkGstin("29AAKFS4821M1Z3").reason).toBe("checksum fails");
    expect(checkGstin("29AAKFS4821M1Z").valid).toBe(false);
    expect(checkGstin("99AAKFS4821M1ZM").valid).toBe(false);
    expect(checkGstin(" 29aakfs 4821m1zm ").valid).toBe(true);
  });
});

describe("normalise", () => {
  it("parses Indian-format and Indic-digit numbers", () => {
    expect(parseNumber("₹ 1,34,520.00")).toBe(134520);
    expect(parseNumber("१,२००")).toBe(1200);
    expect(parseNumber("௨௫௦")).toBe(250);
    expect(parseNumber("Rs. 18.50")).toBe(18.5);
    expect(parseNumber("n/a")).toBeNull();
  });
  it("normalises dates to ISO", () => {
    expect(normaliseDate("22-11-2026")).toBe("2026-11-22");
    expect(normaliseDate("2/1/27")).toBe("2027-01-02");
    expect(normaliseDate("2026-11-22")).toBe("2026-11-22");
  });
  it("maps annotations to fields with page boxes", () => {
    const i = inv("s1");
    expect(i.supplierGstin.value).toBe("29AAKFS4821M1ZM");
    expect(i.lines[0]!.quantity.value).toBe(1200);
    expect(i.lines[0]!.quantity.source?.box).toHaveLength(4);
    expect(i.lines[0]!.quantity.confidence).toBeGreaterThan(0.8);
  });
  it("survives an empty or odd result", () => {
    const i = toInvoice({ result: {}, annotations: {} }, "en-IN");
    expect(i.lines).toEqual([]);
    expect(i.grandTotal.value).toBeNull();
  });
});

describe("three-way match on the samples", () => {
  it("s1 Hindi: 50 boxes short → pay ₹25,104.50, hold ₹1,091.50", () => {
    const m = matchInvoice(inv("s1"), books());
    expect(m.outcome).toBe("split");
    expect(m.payNowPaise).toBe(2510450);
    expect(m.holdPaise).toBe(109150);
    expect(m.exceptions.map((e) => e.code)).toEqual(["short_received"]);
    expect(m.checks.find((c) => c.id === "gstr2b")?.state).toBe("ok");
    expect(m.citations.find((c) => c.field === "lines.0.quantity")?.tone).toBe("warn");
  });
  it("s2 Tamil: pepper ₹14/kg over PO → hold ₹3,675", () => {
    const m = matchInvoice(inv("s2"), books());
    expect(m.outcome).toBe("split");
    expect(m.exceptions.map((e) => e.code)).toEqual(["rate_above_po"]);
    expect(m.holdPaise).toBe(367500);
    expect(m.payNowPaise).toBe(15592500);
  });
  it("s3 English e-invoice: clean → auto-clear", () => {
    const m = matchInvoice(inv("s3"), books());
    expect(m.outcome).toBe("auto_clear");
    expect(m.exceptions).toEqual([]);
    expect(m.payNowPaise).toBe(1416000);
  });
  it("s4 photo: CGST+SGST on inter-state and missing from GSTR-2B → hold all", () => {
    const m = matchInvoice(inv("s4"), books());
    expect(m.outcome).toBe("hold");
    expect(m.exceptions.map((e) => e.code).sort()).toEqual(["not_in_gstr2b", "wrong_tax_type"]);
    expect(m.payNowPaise).toBe(0);
    expect(m.holdPaise).toBe(13452000);
  });
  it("flags a duplicate invoice already booked", () => {
    const m = matchInvoice(inv("s3"), books({ booked: [{ supplierGstin: "36AAFCD2290Q1Z6", invoiceNumber: "DLP/1123/26", at: "2026-12-20T10:00:00Z" }] }));
    expect(m.outcome).toBe("hold");
    expect(m.exceptions.map((e) => e.code)).toContain("duplicate");
  });
  it("flags a changed bank account as a stop", () => {
    const i = inv("s3");
    i.bankIfsc = { ...i.bankIfsc, value: "KKBK0000001" };
    const m = matchInvoice(i, books());
    expect(m.exceptions.map((e) => e.code)).toContain("bank_changed");
    expect(m.payNowPaise).toBe(0);
  });
  it("sends low-confidence reads to a person", () => {
    const i = inv("s3");
    i.grandTotal = { ...i.grandTotal, confidence: 0.4 };
    expect(matchInvoice(i, books()).outcome).toBe("review");
  });
  it("waits for GSTR-2B when the period is not out yet", () => {
    const m = matchInvoice(inv("s4"), books({ today: "2026-12-05" }));
    expect(m.exceptions.map((e) => e.code)).toEqual(["wrong_tax_type"]);
    expect(m.checks.find((c) => c.id === "gstr2b")?.state).toBe("info");
    expect(gstr2bReadyOn("2026-12-03")).toBe("2027-01-14");
  });
  it("handles an unknown invoice with no PO without throwing", () => {
    const m = matchInvoice(toInvoice({ result: { supplier_gstin: "07AAACR5055K1Z8", grand_total: 1000 }, annotations: {} }, "en-IN"), books());
    expect(m.outcome).not.toBe("auto_clear");
    expect(m.exceptions.map((e) => e.code)).toEqual(expect.arrayContaining(["unknown_vendor", "no_po"]));
  });
});

describe("notes", () => {
  it("writes the Hindi note with the exact amounts", () => {
    const i = inv("s1");
    const m = matchInvoice(i, books());
    const n = templateNote(m, i, "Nilgiri Foods Pvt Ltd");
    expect(n.language).toBe("hi-IN");
    expect(n.local).toContain("GRN-0932 के अनुसार 50 nos कम प्राप्त हुए");
    expect(n.local).toContain("₹1,091.50");
    expect(n.english).toContain("₹25,104.50");
    expect(noteKeepsFacts(m, n.english)).toBe(true);
    expect(noteKeepsFacts(m, "Dear supplier, we hold ₹1,000.")).toBe(false);
  });
  it("writes Tamil and Marathi notes", () => {
    for (const [id, lang, word] of [["s2", "ta-IN", "வித்தியாசம்"], ["s4", "mr-IN", "सुधारित बिल"]] as const) {
      const i = inv(id);
      const n = templateNote(matchInvoice(i, books()), i, "Nilgiri Foods Pvt Ltd");
      expect(n.language).toBe(lang);
      expect(n.local).toContain(word);
    }
  });
});

describe("pricing", () => {
  it("prices at the 21 Dec 2026 Sarvam rate card", () => {
    expect(extractCost(1)).toBe(1_000_000);
    expect(llmCost(1500, 900)).toBe(37_500); // ₹0.015 + ₹0.0225
    expect(llmCost(1500, 0, 1000)).toBe(5_250);
  });
  it("models 5,000 invoices a month", () => {
    const r = roi(ROI_DEFAULTS);
    expect(r.aiCostPerInvoice).toBeCloseTo(1.5084, 3);
    expect(r.aiCostPerMonth).toBeCloseTo(7542, 0);
    expect(r.costMultiple).toBeGreaterThan(2);
    expect(r.manualCostPerInvoice).toBeCloseTo(34.1, 1);
    expect(Math.round(r.customerSavingPerMonth)).toBe(121319); // 1,70,500 − 30,000 − 19,181
  });
});

import { applyEdits, sandboxBooks } from "../src/core/sandbox";
import { matchInvoice as match2 } from "../src/core/match";

describe("what-if sandbox", () => {
  it("builds books for an unseen invoice so it clears, then reacts to a short GRN", () => {
    const i = toInvoice({ result: {
      supplier_name: "Acme", supplier_gstin: "29AAKFS4821M1ZM".replace("AAKFS4821M", "AABCA1234B").slice(0, 14) + "X", buyer_gstin: "29AAECN7314K1Z5",
      invoice_number: "A-1", invoice_date: "2026-11-02", po_number: "PO-9",
      line_items: [{ description: "Widget", quantity: 10, rate: 100, taxable_value: 1000, gst_rate: 18 }],
      taxable_total: 1000, cgst_amount: 90, sgst_amount: 90, igst_amount: 0, grand_total: 1180,
    }, annotations: {} }, "en-IN");
    // Give it a valid GSTIN and full confidence, as a good reading would.
    const g = "29AABCA1234B1Z"; i.supplierGstin.value = g + gstinCheckChar(g);
    for (const f of [i.supplierGstin, i.invoiceNumber, i.grandTotal, i.lines[0]!.quantity, i.lines[0]!.rate]) f.confidence = 0.95;
    const b = sandboxBooks(i, books());
    expect(match2(i, b).outcome).toBe("auto_clear");
    const short = applyEdits(b, "PO-9", [{ sku: "TEST-1", received: 8 }]);
    const m = match2(i, short);
    expect(m.outcome).toBe("split");
    expect(m.holdPaise).toBe(23600); // 2 × ₹100 × 1.18
  });
});
