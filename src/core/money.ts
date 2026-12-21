/** Rupees (float, as printed) to integer paise. */
export const toPaise = (rupees: number): number => Math.round(rupees * 100);

const inr = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inr0 = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** ₹25,104.50 */
export const formatPaise = (paise: number): string => `₹${inr.format(paise / 100)}`;

/** ₹26,196 */
export const formatRupees0 = (rupees: number): string => `₹${inr0.format(rupees)}`;

/** Indian grouping for plain numbers: 1,20,000 */
export const formatQty = (n: number): string => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 }).format(n);

/** AI cost: ₹1.00, ₹0.031; micro-rupees in, short rupee string out. */
export function formatCost(micros: number): string {
  const r = micros / 1_000_000;
  if (r === 0) return "₹0.00";
  if (r < 0.01) return `₹${r.toFixed(4)}`;
  if (r < 0.1) return `₹${r.toFixed(3)}`;
  return `₹${r.toFixed(2)}`;
}

/** Unit rate: ₹2,850.00 */
export const formatRate = (rupees: number): string => `₹${inr.format(rupees)}`;
