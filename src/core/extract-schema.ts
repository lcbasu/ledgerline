/**
 * The JSON schema sent to Sarvam Document AI Extract (POST /doc-ai/v1/job/extract, field `schema`).
 * Root object, typed fields, nesting depth ≤ 4, per the API reference (docs.sarvam.ai/openapi/apis.json).
 */
export const INVOICE_SCHEMA = {
  type: "object",
  properties: {
    supplier_name: { type: "string", description: "Seller / supplier legal name as printed, in the script printed" },
    supplier_gstin: { type: "string", description: "Seller GSTIN, 15 characters, e.g. 29AAKFS4821M1ZM" },
    buyer_name: { type: "string", description: "Buyer / bill-to party name" },
    buyer_gstin: { type: "string", description: "Buyer / bill-to GSTIN, 15 characters" },
    invoice_number: { type: "string", description: "Tax invoice number as printed" },
    invoice_date: { type: "string", description: "Invoice date converted to YYYY-MM-DD" },
    po_number: { type: "string", description: "Buyer purchase order (PO) number quoted on the invoice" },
    line_items: {
      type: "array",
      description: "One entry per billed item row",
      items: {
        type: "object",
        properties: {
          description: { type: "string", description: "Item description translated to English" },
          hsn_sac: { type: "string", description: "HSN or SAC code" },
          quantity: { type: "number", description: "Billed quantity" },
          unit: { type: "string", description: "Unit, e.g. nos, kg, box" },
          rate: { type: "number", description: "Rate per unit in rupees, before tax" },
          taxable_value: { type: "number", description: "Line amount before tax, in rupees" },
          gst_rate: { type: "number", description: "Total GST rate percent for the line, e.g. 18" },
        },
      },
    },
    taxable_total: { type: "number", description: "Total taxable value before GST, in rupees" },
    cgst_amount: { type: "number", description: "Total CGST in rupees, 0 if not charged" },
    sgst_amount: { type: "number", description: "Total SGST or UTGST in rupees, 0 if not charged" },
    igst_amount: { type: "number", description: "Total IGST in rupees, 0 if not charged" },
    grand_total: { type: "number", description: "Invoice total payable, including tax, in rupees" },
    bank_ifsc: { type: "string", description: "Supplier bank IFSC code if printed" },
    bank_account_last4: { type: "string", description: "Last 4 digits of supplier bank account number if printed" },
  },
} as const;
