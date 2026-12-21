import { formatPaise } from "./money";
import type { Exception, ExceptionCode, Invoice, MatchResult } from "./types";

export const NOTE_LANGUAGES: Record<string, string> = {
  "en-IN": "English", "hi-IN": "Hindi", "ta-IN": "Tamil", "mr-IN": "Marathi", "kn-IN": "Kannada",
  "te-IN": "Telugu", "bn-IN": "Bengali", "gu-IN": "Gujarati", "ml-IN": "Malayalam", "pa-IN": "Punjabi", "od-IN": "Odia",
};

/** Languages with hand-written templates (₹0 notes, and the fallback if the model fails a check). */
export const TEMPLATE_LANGUAGES = ["en-IN", "hi-IN", "ta-IN", "mr-IN"] as const;
type TL = (typeof TEMPLATE_LANGUAGES)[number];

type F = Record<string, string | number>;
type Phrase = (f: F) => string;

interface Pack {
  greet: (s: string) => string;
  intro: (inv: string, po: string) => string;
  paid: (amt: string) => string;
  close: (buyer: string) => string;
  lines: Partial<Record<ExceptionCode, Phrase>>;
}

const P: Record<TL, Pack> = {
  "en-IN": {
    greet: (s) => `Dear ${s},`,
    intro: (inv, po) => `While checking invoice ${inv}${po ? ` (${po})` : ""} we found:`,
    paid: (a) => `The balance of ${a} is approved for payment.`,
    close: (b) => `Thank you,\nAccounts Payable, ${b}`,
    lines: {
      short_received: (f) => `As per ${f.grn}, ${f.short} ${f.unit} were short received (billed ${f.billed}, received ${f.received}). ${f.hold} is on hold. Please send the balance quantity or issue a credit note.`,
      rate_above_po: (f) => `${f.item} is billed at ₹${f.billedRate}; the rate on ${f.po} is ₹${f.poRate}. The difference of ${f.hold} is on hold. Please send a revised invoice or credit note at the PO rate.`,
      qty_above_po: (f) => `${f.billed} ${f.unit} of ${f.item} are billed, but ${f.po} ordered only ${f.ordered}.`,
      wrong_tax_type: (f) => `You are in ${f.supplierState} and our unit is in ${f.buyerState}, so ${f.expected} applies, but the invoice charges ${f.charged}. Please send a corrected invoice; payment is on hold until then.`,
      not_in_gstr2b: (f) => `This invoice does not appear in our GSTR-2B for ${f.period}. Please report it in your GSTR-1; GST of ${f.tax} is on hold until it appears.`,
      gstin_invalid: (f) => `The GSTIN printed on the invoice (${f.gstin}) is not valid. Please reissue the invoice with the correct GSTIN.`,
      buyer_gstin_mismatch: () => `Our GSTIN on the invoice is not correct. Please reissue the invoice with our correct GSTIN.`,
      no_po: (f) => `The PO number on the invoice${f.po ? ` (${f.po})` : ""} is not in our records. Please share the correct PO number.`,
      line_not_on_po: (f) => `"${f.item}" is not on ${f.po}. Please share the order reference for it.`,
      tax_rate_mismatch: (f) => `${f.item} is taxed at ${f.billed}% GST; the PO says ${f.po}%.`,
      tax_arithmetic: (f) => `Tax charged is ${f.charged}, but the line rates add up to ${f.expected}.`,
      total_arithmetic: (f) => `The invoice total is ${f.total}, but the amounts add up to ${f.sum}.`,
      future_date: (f) => `The invoice is dated ${f.date}, which is in the future.`,
    },
  },
  "hi-IN": {
    greet: (s) => `नमस्ते ${s},`,
    intro: (inv, po) => `बिल ${inv}${po ? ` (${po})` : ""} की जाँच में ये बातें मिलीं:`,
    paid: (a) => `बाकी राशि ${a} का भुगतान मंज़ूर कर दिया गया है।`,
    close: (b) => `धन्यवाद,\nलेखा देय विभाग, ${b}`,
    lines: {
      short_received: (f) => `${f.grn} के अनुसार ${f.short} ${f.unit} कम प्राप्त हुए (बिल ${f.billed}, प्राप्त ${f.received})। ${f.hold} रोका गया है। कृपया शेष माल भेजें या क्रेडिट नोट जारी करें।`,
      rate_above_po: (f) => `${f.item} की दर ₹${f.billedRate} लगाई गई है, जबकि ${f.po} में दर ₹${f.poRate} है। अंतर ${f.hold} रोका गया है। कृपया PO दर पर संशोधित बिल या क्रेडिट नोट भेजें।`,
      qty_above_po: (f) => `${f.item} की ${f.billed} ${f.unit} बिल की गई है, जबकि ${f.po} में केवल ${f.ordered} का ऑर्डर है।`,
      wrong_tax_type: (f) => `आप ${f.supplierState} में हैं और हमारी इकाई ${f.buyerState} में है, इसलिए ${f.expected} लगना चाहिए, पर बिल में ${f.charged} लगाया गया है। कृपया संशोधित बिल भेजें; तब तक भुगतान रोका गया है।`,
      not_in_gstr2b: (f) => `यह बिल ${f.period} के GSTR-2B में नहीं दिख रहा है। कृपया इसे अपने GSTR-1 में दर्ज करें; तब तक GST राशि ${f.tax} रोकी गई है।`,
      gstin_invalid: (f) => `बिल पर छपा GSTIN (${f.gstin}) मान्य नहीं है। कृपया सही GSTIN के साथ बिल दोबारा जारी करें।`,
      buyer_gstin_mismatch: () => `बिल पर हमारा GSTIN सही नहीं है। कृपया हमारे सही GSTIN के साथ बिल दोबारा जारी करें।`,
      no_po: (f) => `बिल पर दिया गया PO नंबर${f.po ? ` (${f.po})` : ""} हमारे रिकॉर्ड में नहीं है। कृपया सही PO नंबर बताएं।`,
      line_not_on_po: (f) => `"${f.item}" ${f.po} में शामिल नहीं है। कृपया इसका ऑर्डर संदर्भ बताएं।`,
      tax_rate_mismatch: (f) => `${f.item} पर ${f.billed}% GST लगाया गया है, जबकि PO में ${f.po}% है।`,
      tax_arithmetic: (f) => `बिल में कर ${f.charged} है, पर लाइन दरों के अनुसार ${f.expected} बनता है।`,
      total_arithmetic: (f) => `बिल का कुल ${f.total} है, पर जोड़ ${f.sum} बनता है।`,
      future_date: (f) => `बिल की तारीख ${f.date} आगे की है।`,
    },
  },
  "ta-IN": {
    greet: (s) => `வணக்கம் ${s},`,
    intro: (inv, po) => `பில் ${inv}${po ? ` (${po})` : ""} சரிபார்ப்பில் கீழ்க்கண்டவை கண்டறியப்பட்டன:`,
    paid: (a) => `மீதித் தொகை ${a} செலுத்த ஒப்புதல் அளிக்கப்பட்டுள்ளது.`,
    close: (b) => `நன்றி,\nகணக்குப் பிரிவு, ${b}`,
    lines: {
      short_received: (f) => `${f.grn} படி ${f.short} ${f.unit} குறைவாக வந்துள்ளது (பில்: ${f.billed}, பெறப்பட்டது: ${f.received}). ${f.hold} நிறுத்தி வைக்கப்பட்டுள்ளது. மீதமுள்ள சரக்கை அனுப்பவும் அல்லது கடன் குறிப்பு வழங்கவும்.`,
      rate_above_po: (f) => `${f.item} விலை ₹${f.billedRate} என பில் செய்யப்பட்டுள்ளது; ${f.po}-இல் விலை ₹${f.poRate}. வித்தியாசம் ${f.hold} நிறுத்தி வைக்கப்பட்டுள்ளது. PO விலையில் திருத்திய பில் அல்லது கடன் குறிப்பு அனுப்பவும்.`,
      qty_above_po: (f) => `${f.item} ${f.billed} ${f.unit} பில் செய்யப்பட்டுள்ளது; ${f.po}-இல் ${f.ordered} மட்டுமே ஆர்டர் செய்யப்பட்டது.`,
      wrong_tax_type: (f) => `நீங்கள் ${f.supplierState}-இலும் எங்கள் அலகு ${f.buyerState}-இலும் உள்ளதால் ${f.expected} விதிக்கப்பட வேண்டும்; ஆனால் பில்லில் ${f.charged} விதிக்கப்பட்டுள்ளது. திருத்திய பில் அனுப்பவும்; அதுவரை பணம் நிறுத்தி வைக்கப்பட்டுள்ளது.`,
      not_in_gstr2b: (f) => `இந்த பில் ${f.period} GSTR-2B-இல் இல்லை. உங்கள் GSTR-1-இல் பதிவு செய்யவும்; அதுவரை GST தொகை ${f.tax} நிறுத்தி வைக்கப்பட்டுள்ளது.`,
      gstin_invalid: (f) => `பில்லில் உள்ள GSTIN (${f.gstin}) செல்லுபடியாகவில்லை. சரியான GSTIN-உடன் பில்லை மீண்டும் வழங்கவும்.`,
      buyer_gstin_mismatch: () => `பில்லில் எங்கள் GSTIN தவறாக உள்ளது. சரியான GSTIN-உடன் பில்லை மீண்டும் வழங்கவும்.`,
      no_po: (f) => `பில்லில் உள்ள PO எண்${f.po ? ` (${f.po})` : ""} எங்கள் பதிவுகளில் இல்லை. சரியான PO எண்ணைத் தெரிவிக்கவும்.`,
      line_not_on_po: (f) => `"${f.item}" ${f.po}-இல் இல்லை. இதற்கான ஆர்டர் விவரத்தைத் தெரிவிக்கவும்.`,
      tax_rate_mismatch: (f) => `${f.item}-க்கு ${f.billed}% GST விதிக்கப்பட்டுள்ளது; PO-வில் ${f.po}%.`,
      tax_arithmetic: (f) => `பில்லில் வரி ${f.charged}; வரி விகிதப்படி ${f.expected} வர வேண்டும்.`,
      total_arithmetic: (f) => `பில் மொத்தம் ${f.total}; கூட்டினால் ${f.sum} வருகிறது.`,
      future_date: (f) => `பில் தேதி ${f.date} எதிர்காலத் தேதியாக உள்ளது.`,
    },
  },
  "mr-IN": {
    greet: (s) => `नमस्कार ${s},`,
    intro: (inv, po) => `बिल ${inv}${po ? ` (${po})` : ""} तपासताना पुढील बाबी आढळल्या:`,
    paid: (a) => `उर्वरित ${a} रकमेचे पेमेंट मंजूर केले आहे.`,
    close: (b) => `धन्यवाद,\nलेखा विभाग, ${b}`,
    lines: {
      short_received: (f) => `${f.grn} नुसार ${f.short} ${f.unit} कमी मिळाले (बिल: ${f.billed}, मिळाले: ${f.received}). ${f.hold} रोखून ठेवले आहेत. कृपया उरलेला माल पाठवा किंवा क्रेडिट नोट द्या.`,
      rate_above_po: (f) => `${f.item} चा दर ₹${f.billedRate} लावला आहे, तर ${f.po} मध्ये दर ₹${f.poRate} आहे. फरक ${f.hold} रोखून ठेवला आहे. कृपया PO दराने सुधारित बिल किंवा क्रेडिट नोट पाठवा.`,
      qty_above_po: (f) => `${f.item} चे ${f.billed} ${f.unit} बिल केले आहे, पण ${f.po} मध्ये फक्त ${f.ordered} ची ऑर्डर आहे.`,
      wrong_tax_type: (f) => `आपण ${f.supplierState} मध्ये आणि आमचे युनिट ${f.buyerState} मध्ये असल्याने ${f.expected} लागू होतो, पण बिलावर ${f.charged} लावला आहे. कृपया सुधारित बिल पाठवा; तोपर्यंत पेमेंट रोखून ठेवले आहे.`,
      not_in_gstr2b: (f) => `हे बिल ${f.period} च्या GSTR-2B मध्ये दिसत नाही. कृपया ते आपल्या GSTR-1 मध्ये नोंदवा; तोपर्यंत GST रक्कम ${f.tax} रोखून ठेवली आहे.`,
      gstin_invalid: (f) => `बिलावरील GSTIN (${f.gstin}) वैध नाही. कृपया योग्य GSTIN सह बिल पुन्हा द्या.`,
      buyer_gstin_mismatch: () => `बिलावर आमचा GSTIN चुकीचा आहे. कृपया योग्य GSTIN सह बिल पुन्हा द्या.`,
      no_po: (f) => `बिलावरील PO क्रमांक${f.po ? ` (${f.po})` : ""} आमच्या नोंदीत नाही. कृपया योग्य PO क्रमांक कळवा.`,
      line_not_on_po: (f) => `"${f.item}" ${f.po} मध्ये नाही. कृपया याचा ऑर्डर संदर्भ कळवा.`,
      tax_rate_mismatch: (f) => `${f.item} वर ${f.billed}% GST लावला आहे, तर PO मध्ये ${f.po}% आहे.`,
      tax_arithmetic: (f) => `बिलावरील कर ${f.charged} आहे, पण दरांनुसार ${f.expected} येतो.`,
      total_arithmetic: (f) => `बिलाची एकूण रक्कम ${f.total} आहे, पण बेरीज ${f.sum} येते.`,
      future_date: (f) => `बिलाची तारीख ${f.date} पुढची आहे.`,
    },
  },
};

export interface NoteDraft {
  language: string;
  local: string;
  english: string;
  /** "template" = written by rules, ₹0; "model" = Sarvam 105B. */
  by: "template" | "model";
}

export const supplierExceptions = (m: MatchResult): Exception[] => m.exceptions.filter((e) => e.supplierAction);

/** Pick the note language: vendor preference, else the invoice's own language, else English. */
export function noteLanguageFor(m: MatchResult, inv: Invoice): string {
  if (m.vendor?.noteLanguage) return m.vendor.noteLanguage;
  if (inv.language && inv.language !== "en-IN" && NOTE_LANGUAGES[inv.language]) return inv.language;
  return "en-IN";
}

/** Units in the note's own language: "50 nos" reads oddly in a Hindi sentence. */
const UNITS: Partial<Record<TL, Record<string, string>>> = {
  "hi-IN": { nos: "नग", kg: "किलो", box: "डिब्बे", pcs: "नग" },
  "ta-IN": { nos: "எண்ணிக்கை", kg: "கிலோ", box: "பெட்டிகள்", pcs: "எண்ணிக்கை" },
  "mr-IN": { nos: "नग", kg: "किलो", box: "खोकी", pcs: "नग" },
};

function render(pack: Pack, m: MatchResult, inv: Invoice, buyer: string, lang: TL = "en-IN"): string {
  const supplier = m.vendor?.name ?? inv.supplierName.value ?? "Supplier";
  const local = (f: Record<string, string | number>) => (f.unit && UNITS[lang]?.[String(f.unit)] ? { ...f, unit: UNITS[lang]![String(f.unit)]! } : f);
  const items = supplierExceptions(m)
    .map((e) => pack.lines[e.code]?.(local(e.facts)))
    .filter((s): s is string => Boolean(s));
  const out = [pack.greet(supplier), "", pack.intro(inv.invoiceNumber.value ?? "", m.poNumber ?? ""), ...items.map((s) => `• ${s}`)];
  if (m.payNowPaise > 0 && m.holdPaise > 0) out.push("", pack.paid(formatPaise(m.payNowPaise)));
  out.push("", pack.close(buyer));
  return out.join("\n");
}

export function templateNote(m: MatchResult, inv: Invoice, buyer: string, language = noteLanguageFor(m, inv)): NoteDraft {
  const lang = (TEMPLATE_LANGUAGES as readonly string[]).includes(language) ? (language as TL) : "en-IN";
  return { language: lang, local: render(P[lang], m, inv, buyer, lang), english: render(P["en-IN"], m, inv, buyer), by: "template" };
}

/** Messages for Sarvam 105B. Facts only; the model may not add amounts. */
export function notePrompt(m: MatchResult, inv: Invoice, buyer: string, language: string) {
  const facts = {
    supplier: m.vendor?.name ?? inv.supplierName.value,
    buyer,
    invoice: inv.invoiceNumber.value,
    po: m.poNumber,
    pay_now: m.payNowPaise > 0 ? formatPaise(m.payNowPaise) : null,
    on_hold: formatPaise(m.holdPaise),
    issues: supplierExceptions(m).map((e) => ({ code: e.code, reason: e.reason, facts: e.facts })),
  };
  return [
    {
      role: "system" as const,
      content:
        "You write short, polite notes from an Indian company's accounts-payable team to a supplier about problems found in their invoice. " +
        "Use only the facts given. Copy every amount, quantity, document number and date exactly as given; never compute or invent new ones. " +
        "One short paragraph per issue saying what was found and what the supplier should do. No legal threats. Sign off as Accounts Payable, then the buyer name.",
    },
    {
      role: "user" as const,
      content: `Write the note in ${NOTE_LANGUAGES[language] ?? "English"} and also in English. Facts:\n${JSON.stringify(facts)}`,
    },
  ];
}

export const NOTE_RESPONSE_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "supplier_note",
    strict: true,
    schema: {
      type: "object",
      properties: { local: { type: "string" }, english: { type: "string" } },
      required: ["local", "english"],
      additionalProperties: false,
    },
  },
} as const;

/**
 * Guard against a model that changes numbers: every ₹ amount and document number in the facts must
 * appear verbatim in the English draft. If not, Ledgerline falls back to the template.
 */
export function noteKeepsFacts(m: MatchResult, english: string): boolean {
  const must = new Set<string>();
  for (const e of supplierExceptions(m)) {
    for (const v of Object.values(e.facts)) {
      const s = String(v);
      if (/^₹/.test(s) || /^(PO|GRN)-/.test(s)) must.add(s.replace(/^₹/, ""));
    }
  }
  return [...must].every((s) => english.includes(s));
}
