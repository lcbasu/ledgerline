/** The four demo invoices shown on the inbox. Files live in public/samples/. */
export interface Sample {
  id: string;
  file: string;
  preview: string;
  thumb: string;
  mime: string;
  language: string;
  title: string;
  supplier: string;
  shows: string;
  format: string;
}

export const SAMPLES: Sample[] = [
  { id: "s1", file: "/samples/s1-balaji-hindi.pdf", preview: "/samples/s1-page1.png", thumb: "/samples/s1-thumb.jpg", mime: "application/pdf", language: "hi-IN",
    title: "Hindi · scanned PDF", supplier: "Shree Balaji Packaging", shows: "50 boxes short on the GRN: pay part, hold part", format: "Scanned PDF" },
  { id: "s2", file: "/samples/s2-murugan-tamil.png", preview: "/samples/s2-murugan-tamil.png", thumb: "/samples/s2-thumb.jpg", mime: "image/png", language: "ta-IN",
    title: "Tamil · phone scan", supplier: "Sri Murugan Traders", shows: "Pepper billed ₹14/kg over the PO rate", format: "PNG" },
  { id: "s3", file: "/samples/s3-deccan-english.pdf", preview: "/samples/s3-page1.png", thumb: "/samples/s3-thumb.jpg", mime: "application/pdf", language: "en-IN",
    title: "English · e-invoice PDF", supplier: "Deccan Labels & Print", shows: "Clean: auto-cleared, no model call after reading", format: "Digital PDF" },
  { id: "s4", file: "/samples/s4-sahyadri-photo.jpg", preview: "/samples/s4-sahyadri-photo.jpg", thumb: "/samples/s4-thumb.jpg", mime: "image/jpeg", language: "en-IN",
    title: "Phone photo · Pune supplier", supplier: "Sahyadri Steel Containers", shows: "CGST+SGST on an inter-state sale, missing from GSTR-2B", format: "Photo JPG" },
];
