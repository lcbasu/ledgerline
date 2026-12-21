const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** GST state codes (first two digits of a GSTIN). */
export const STATES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
  "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
  "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
  "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
  "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka",
  "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
  "97": "Other Territory",
};

/** Upper-case, drop spaces and punctuation OCR often adds. */
export function normaliseGstin(raw: string | null | undefined): string {
  return (raw ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
}

/** The 15th character of a GSTIN, from the first 14 (GSTN's mod-36 checksum). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARS.indexOf(first14[i] ?? "");
    if (v < 0) throw new Error("bad GSTIN character");
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36]!;
}

export interface GstinCheck {
  valid: boolean;
  reason: string | null;
  state: string | null;
  stateCode: string | null;
}

export function checkGstin(raw: string | null | undefined): GstinCheck {
  const g = normaliseGstin(raw);
  if (!g) return { valid: false, reason: "not printed", state: null, stateCode: null };
  if (g.length !== 15) return { valid: false, reason: `${g.length} characters, needs 15`, state: null, stateCode: null };
  const code = g.slice(0, 2);
  const state = STATES[code] ?? null;
  if (!SHAPE.test(g)) return { valid: false, reason: "wrong format", state, stateCode: code };
  if (!state) return { valid: false, reason: `unknown state code ${code}`, state: null, stateCode: code };
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) return { valid: false, reason: "checksum fails", state, stateCode: code };
  return { valid: true, reason: null, state, stateCode: code };
}

export function stateCodeOf(gstin: string): string {
  return normaliseGstin(gstin).slice(0, 2);
}
