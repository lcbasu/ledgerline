/**
 * Sarvam pay-as-you-go prices, read from https://www.sarvam.ai/api-pricing on 21 Dec 2026.
 * All costs inside Ledgerline are integer micro-rupees (1 ₹ = 1,000,000 µ₹) so sums never drift.
 */
export const PRICING = {
  source: "https://www.sarvam.ai/api-pricing",
  readOn: "2026-12-21",
  plan: "Pay as you go",
  docAiExtractPerPage: 1_000_000, // ₹1.00 / page (Extraction API)
  docAiParsePerPage: 500_000, // ₹0.50 / page (Parse API) — Ledgerline does not call Parse
  llm105bInputPerM: 10_000_000, // ₹10 / 1M input tokens (introductory)
  llm105bCachedInputPerM: 250_000, // ₹0.25 / 1M cached input tokens
  llm105bOutputPerM: 25_000_000, // ₹25 / 1M output tokens
  translatePer1kChars: 2_000_000, // ₹2.00 / 1,000 characters
} as const;

export type StepKind = "read" | "check" | "note";

export interface StepCost {
  step: StepKind;
  label: string;
  vendor: string;
  units: string;
  costMicros: number;
  ms: number;
  /** "live" = measured on a real Sarvam call; "cached" = re-used, no call; "recorded" = replayed fixture. */
  basis: "live" | "cached" | "recorded" | "rules";
}

export const extractCost = (pages: number): number => pages * PRICING.docAiExtractPerPage;

export function llmCost(promptTokens: number, completionTokens: number, cachedTokens = 0): number {
  const fresh = Math.max(0, promptTokens - cachedTokens);
  return Math.round(
    (fresh * PRICING.llm105bInputPerM + cachedTokens * PRICING.llm105bCachedInputPerM + completionTokens * PRICING.llm105bOutputPerM) / 1_000_000,
  );
}

export const translateCost = (chars: number): number => Math.round((chars * PRICING.translatePer1kChars) / 1000);

/** Monthly model for the ROI panel. Every input is visible and editable in the UI. */
export interface RoiInput {
  invoicesPerMonth: number;
  pagesPerInvoice: number;
  exceptionShare: number; // 0..1, invoices that need a note
  noteTokensIn: number;
  noteTokensOut: number;
  /** Fully loaded cost of an AP executive per hour, ₹. */
  hourlyCost: number;
  manualMinutesPerInvoice: number;
  reviewMinutesPerException: number;
  pricePerInvoice: number; // ₹ we charge
}

export interface RoiOutput {
  manualCostPerInvoice: number; // ₹
  aiCostPerInvoice: number; // ₹
  aiCostPerMonth: number; // ₹
  manualCostPerMonth: number; // ₹
  hoursSavedPerMonth: number;
  /** People still review exceptions: minutes × hourly cost. */
  residualReviewCostPerMonth: number; // ₹
  revenuePerMonth: number; // ₹
  /** Manual cost − (our price + residual review). */
  customerSavingPerMonth: number; // ₹
  grossMargin: number; // 0..1
  costMultiple: number; // price / AI cost
}

export function roi(i: RoiInput): RoiOutput {
  const read = (i.pagesPerInvoice * PRICING.docAiExtractPerPage) / 1e6;
  const note = (i.exceptionShare * llmCost(i.noteTokensIn, i.noteTokensOut)) / 1e6;
  const aiCostPerInvoice = read + note;
  const aiCostPerMonth = aiCostPerInvoice * i.invoicesPerMonth;
  const manualCostPerInvoice = (i.manualMinutesPerInvoice / 60) * i.hourlyCost;
  const manualCostPerMonth = manualCostPerInvoice * i.invoicesPerMonth;
  const minutesAfter = i.exceptionShare * i.reviewMinutesPerException;
  const hoursSavedPerMonth = ((i.manualMinutesPerInvoice - minutesAfter) * i.invoicesPerMonth) / 60;
  const residualReviewCostPerMonth = ((minutesAfter / 60) * i.hourlyCost) * i.invoicesPerMonth;
  const revenuePerMonth = i.pricePerInvoice * i.invoicesPerMonth;
  return {
    manualCostPerInvoice, aiCostPerInvoice, aiCostPerMonth, manualCostPerMonth, hoursSavedPerMonth, residualReviewCostPerMonth, revenuePerMonth,
    customerSavingPerMonth: manualCostPerMonth - revenuePerMonth - residualReviewCostPerMonth,
    grossMargin: revenuePerMonth ? 1 - aiCostPerMonth / revenuePerMonth : 0,
    costMultiple: aiCostPerInvoice ? i.pricePerInvoice / aiCostPerInvoice : 0,
  };
}

export const ROI_DEFAULTS: RoiInput = {
  invoicesPerMonth: 5000,
  pagesPerInvoice: 1.5,
  exceptionShare: 0.225, // Ardent Partners 2023: 22.5% of invoices flagged as exceptions
  noteTokensIn: 1500,
  noteTokensOut: 900,
  // ₹3.9 lakh/yr AP executive (AmbitionBox, Dec 2026) × 1.4 loading ÷ 1,600 working hours ≈ ₹341/h. Estimate.
  hourlyCost: 341,
  // Pull PO and GRN, compare lines, check GST and GSTR-2B, key into the ERP. Estimate; replace with interview data.
  manualMinutesPerInvoice: 6,
  reviewMinutesPerException: 3,
  pricePerInvoice: 6,
};
