#!/usr/bin/env node
// Builds demo fixtures for the four sample invoices in the exact shape of Sarvam Document AI's
// extract results (GET /doc-ai/v1/job/{id}/results): `result` + `annotations` (confidence, sources
// with page_num and bbox_norm). Values are what each sample prints; boxes come from
// samples-src/boxes.json (measured by make-samples.mjs). These are SYNTHETIC until
// `npm run record` replaces them with real recorded Sarvam responses.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const boxes = JSON.parse(readFileSync(join(root, "samples-src/boxes.json"), "utf8"));

const V = {
  s1: {
    supplier_name: "श्री बालाजी पैकेजिंग", supplier_gstin: "29AAKFS4821M1ZM", buyer_name: "Nilgiri Foods Pvt Ltd", buyer_gstin: "29AAECN7314K1Z5",
    invoice_number: "INV/26-27/0871", invoice_date: "2026-11-22", po_number: "PO-4471",
    line_items: [{ description: "Corrugated box 5-ply 18x12x10 in", hsn_sac: "4819", quantity: 1200, unit: "nos", rate: 18.5, taxable_value: 22200, gst_rate: 18 }],
    taxable_total: 22200, cgst_amount: 1998, sgst_amount: 1998, igst_amount: 0, grand_total: 26196, bank_ifsc: "HDFC0001234", bank_account_last4: "4417",
  },
  s2: {
    supplier_name: "ஸ்ரீ முருகன் டிரேடர்ஸ்", supplier_gstin: "33AHMPM5521R1ZT", buyer_name: "Nilgiri Foods Pvt Ltd", buyer_gstin: "33AAECN7314K1ZG",
    invoice_number: "SMT/2026/1184", invoice_date: "2026-11-19", po_number: "PO-4502",
    line_items: [
      { description: "Black pepper whole, garbled", hsn_sac: "0904", quantity: 250, unit: "kg", rate: 412, taxable_value: 103000, gst_rate: 5 },
      { description: "Green cardamom 8 mm", hsn_sac: "0908", quantity: 20, unit: "kg", rate: 2450, taxable_value: 49000, gst_rate: 5 },
    ],
    taxable_total: 152000, cgst_amount: 3800, sgst_amount: 3800, igst_amount: 0, grand_total: 159600, bank_ifsc: "IOBA0000456", bank_account_last4: "2290",
  },
  s3: {
    supplier_name: "Deccan Labels & Print Pvt Ltd", supplier_gstin: "36AAFCD2290Q1Z6", buyer_name: "Nilgiri Foods Pvt Ltd", buyer_gstin: "29AAECN7314K1Z5",
    invoice_number: "DLP/1123/26", invoice_date: "2026-11-14", po_number: "PO-4488",
    line_items: [{ description: "Printed BOPP labels 100 x 50 mm, 4 colour", hsn_sac: "4821", quantity: 10000, unit: "nos", rate: 1.2, taxable_value: 12000, gst_rate: 18 }],
    taxable_total: 12000, cgst_amount: 0, sgst_amount: 0, igst_amount: 2160, grand_total: 14160, bank_ifsc: "ICIC0000789", bank_account_last4: "8812",
  },
  s4: {
    supplier_name: "Sahyadri Steel Containers Pvt Ltd", supplier_gstin: "27AAJCS6408H1Z5", buyer_name: "Nilgiri Foods Pvt Ltd", buyer_gstin: "29AAECN7314K1Z5",
    invoice_number: "SSC/26-27/0412", invoice_date: "2026-11-26", po_number: "PO-4495",
    line_items: [{ description: "SS 304 drum, 200 litre, open top with clamp", hsn_sac: "7310", quantity: 40, unit: "nos", rate: 2850, taxable_value: 114000, gst_rate: 18 }],
    taxable_total: 114000, cgst_amount: 10260, sgst_amount: 10260, igst_amount: 0, grand_total: 134520, bank_ifsc: "SBIN0004321", bank_account_last4: "6650",
  },
};
const FILES = { s1: "s1-balaji-hindi.pdf", s2: "s2-murugan-tamil.png", s3: "s3-deccan-english.pdf", s4: "s4-sahyadri-photo.jpg" };
// Photos read a little less surely than digital PDFs.
const BASE = { s1: 0.95, s2: 0.94, s3: 0.99, s4: 0.9 };

// Deterministic jitter so confidences look like a model's, not a constant.
const jitter = (key) => { let h = 0; for (const c of key) h = (h * 31 + c.charCodeAt(0)) | 0; return ((h >>> 0) % 40) / 1000; };

function annotate(id, value, path) {
  if (Array.isArray(value)) return value.map((v, i) => annotate(id, v, `${path}.${i}`));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, annotate(id, v, path ? `${path}.${k}` : k)]));
  const box = boxes[id].boxes[path];
  const conf = Math.min(0.995, Math.round((BASE[id] + jitter(path) - 0.01) * 1000) / 1000);
  // Fields printed as zero (e.g. no IGST) are inferred, not read: no source box.
  return box ? { confidence: conf, sources: [{ page_num: 1, filename: FILES[id], bbox_norm: box }] } : { confidence: value === 0 ? 0.9 : 0, sources: [] };
}

const out = {};
for (const id of Object.keys(V)) {
  const sha256 = createHash("sha256").update(readFileSync(join(root, "public/samples", FILES[id]))).digest("hex");
  out[id] = {
    sha256, file: FILES[id], language: boxes[id].lang, recorded: false,
    response: { type: "extract", job_id: `fixture-${id}`, status: "completed", usage: { pages_total: 1, pages_processed: 1, pages_succeeded: 1, pages_failed: 0 }, result: V[id], annotations: annotate(id, V[id], ""), version: 1 },
  };
}
writeFileSync(join(root, "src/adapters/fixtures.json"), JSON.stringify(out, null, 1) + "\n");
console.log("✓ src/adapters/fixtures.json", Object.keys(out).join(", "));
