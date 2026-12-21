import type { Books } from "../core/types";

/**
 * Demo books for a fictional buyer, Nilgiri Foods Pvt Ltd (two GST registrations: Bengaluru and
 * Coimbatore). Every supplier, GSTIN and number here is invented; GSTINs pass the GSTN checksum.
 * In production these rows come from the ERP (Tally / SAP export) and the GST portal's GSTR-2B JSON.
 */
export const DEMO_BOOKS: Omit<Books, "today" | "booked"> = {
  buyerName: "Nilgiri Foods Pvt Ltd",
  buyerGstins: ["29AAECN7314K1Z5", "33AAECN7314K1ZG"],
  vendors: [
    { gstin: "29AAKFS4821M1ZM", name: "Shree Balaji Packaging", noteLanguage: "hi-IN", bankIfsc: "HDFC0001234", bankAccountLast4: "4417", bankChangedOn: "2026-03-02", msme: "small", paymentTermsDays: 45 },
    { gstin: "33AHMPM5521R1ZT", name: "Sri Murugan Traders", noteLanguage: "ta-IN", bankIfsc: "IOBA0000456", bankAccountLast4: "2290", bankChangedOn: "2025-08-19", msme: "micro", paymentTermsDays: 30 },
    { gstin: "36AAFCD2290Q1Z6", name: "Deccan Labels & Print Pvt Ltd", noteLanguage: "en-IN", bankIfsc: "ICIC0000789", bankAccountLast4: "8812", bankChangedOn: "2024-11-11", msme: "small", paymentTermsDays: 45 },
    { gstin: "27AAJCS6408H1Z5", name: "Sahyadri Steel Containers Pvt Ltd", noteLanguage: "mr-IN", bankIfsc: "SBIN0004321", bankAccountLast4: "6650", bankChangedOn: "2025-12-01", msme: "medium", paymentTermsDays: 60 },
  ],
  purchaseOrders: [
    { number: "PO-4471", date: "2026-11-10", supplierGstin: "29AAKFS4821M1ZM", buyerGstin: "29AAECN7314K1Z5",
      lines: [{ sku: "BOX-5PLY-181210", description: "Corrugated box 5-ply 18x12x10", hsn: "4819", quantity: 1200, unit: "nos", rate: 18.5, gstRate: 18 }] },
    { number: "PO-4502", date: "2026-11-05", supplierGstin: "33AHMPM5521R1ZT", buyerGstin: "33AAECN7314K1ZG",
      lines: [
        { sku: "PEP-BLK-KG", description: "Black pepper whole, garbled", hsn: "0904", quantity: 250, unit: "kg", rate: 398, gstRate: 5 },
        { sku: "CARD-8MM", description: "Green cardamom 8 mm", hsn: "0908", quantity: 20, unit: "kg", rate: 2450, gstRate: 5 },
      ] },
    { number: "PO-4488", date: "2026-11-03", supplierGstin: "36AAFCD2290Q1Z6", buyerGstin: "29AAECN7314K1Z5",
      lines: [{ sku: "LBL-BOPP-10050", description: "Printed BOPP labels 100x50 mm", hsn: "4821", quantity: 10000, unit: "nos", rate: 1.2, gstRate: 18 }] },
    { number: "PO-4495", date: "2026-11-12", supplierGstin: "27AAJCS6408H1Z5", buyerGstin: "29AAECN7314K1Z5",
      lines: [{ sku: "DRUM-SS-200L", description: "Stainless steel drum 200 litre", hsn: "7310", quantity: 40, unit: "nos", rate: 2850, gstRate: 18 }] },
  ],
  goodsReceipts: [
    { number: "GRN-0932", poNumber: "PO-4471", date: "2026-11-21", lines: [{ sku: "BOX-5PLY-181210", received: 1150, rejected: 0 }] },
    { number: "GRN-0951", poNumber: "PO-4502", date: "2026-11-18", lines: [{ sku: "PEP-BLK-KG", received: 250, rejected: 0 }, { sku: "CARD-8MM", received: 20, rejected: 0 }] },
    { number: "GRN-0940", poNumber: "PO-4488", date: "2026-11-15", lines: [{ sku: "LBL-BOPP-10050", received: 10000, rejected: 0 }] },
    { number: "GRN-0947", poNumber: "PO-4495", date: "2026-11-27", lines: [{ sku: "DRUM-SS-200L", received: 40, rejected: 0 }] },
  ],
  gstr2b: [
    { supplierGstin: "29AAKFS4821M1ZM", invoiceNumber: "INV/26-27/0871", invoiceDate: "2026-11-22", taxableValue: 22200, tax: 3996, period: "2026-11" },
    { supplierGstin: "33AHMPM5521R1ZT", invoiceNumber: "SMT/2026/1184", invoiceDate: "2026-11-19", taxableValue: 152000, tax: 7600, period: "2026-11" },
    { supplierGstin: "36AAFCD2290Q1Z6", invoiceNumber: "DLP/1123/26", invoiceDate: "2026-11-14", taxableValue: 12000, tax: 2160, period: "2026-11" },
    // Sahyadri's SSC/26-27/0412 is deliberately absent: the supplier has not filed GSTR-1 for it.
  ],
};

/** Today's date in India, YYYY-MM-DD. */
export const todayIst = (now = new Date()): string =>
  new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export function demoBooks(booked: Books["booked"] = [], today = todayIst()): Books {
  return { ...DEMO_BOOKS, booked, today };
}
