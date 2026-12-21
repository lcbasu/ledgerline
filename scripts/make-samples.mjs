#!/usr/bin/env node
// Renders the four sample invoices (samples-src/invoice.html) with headless Chrome:
//   s1 Hindi, scanned PDF (image-only) · s2 Tamil, flat phone scan PNG
//   s3 English, digital PDF with text layer · s4 English/Marathi, phone photo JPG
// and writes the printed positions of every field to samples-src/boxes.json (used to build the
// demo fixtures in src/adapters/fixtures.ts). Run on a dev machine: `npm run samples`.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(new URL("..", import.meta.url).pathname);
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
if (!existsSync(CHROME)) throw new Error(`Chrome not found at ${CHROME}; set CHROME=`);
const src = pathToFileURL(join(root, "samples-src/invoice.html")).href;
const out = join(root, "public/samples");
const tmp = mkdtempSync(join(tmpdir(), "ledgerline-samples-"));
const base = ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${tmp}/profile`, "--virtual-time-budget=10000", "--run-all-compositor-stages-before-draw"];
const chrome = (args) => execFileSync(CHROME, [...base, ...args], { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 << 20 }).toString();

const SAMPLES = [
  { id: "s1", file: "s1-balaji-hindi.pdf", kind: "scan-pdf" },
  { id: "s2", file: "s2-murugan-tamil.png", kind: "png" },
  { id: "s3", file: "s3-deccan-english.pdf", kind: "digital-pdf" },
  { id: "s4", file: "s4-sahyadri-photo.jpg", kind: "jpg" },
];

const boxes = {};
for (const s of SAMPLES) {
  const url = `${src}?id=${s.id}`;
  const dom = chrome(["--window-size=794,1123", "--dump-dom", url]);
  const m = /BOXES(.*?)ENDBOXES/s.exec(dom);
  if (!m) throw new Error(`no boxes for ${s.id}`);
  boxes[s.id] = JSON.parse(m[1].replaceAll("&quot;", '"'));

  const png = join(tmp, `${s.id}.png`);
  chrome(["--window-size=794,1123", "--force-device-scale-factor=2", `--screenshot=${png}`, url]);
  // Page image the app draws citation boxes on (PDFs only; images are their own preview)
  if (s.kind.endsWith("pdf")) copyFileSync(png, join(out, `${s.id}-page1.png`));

  if (s.kind === "png") copyFileSync(png, join(out, s.file));
  if (s.kind === "jpg") execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "78", png, "--out", join(out, s.file)], { stdio: "ignore" });
  if (s.kind === "digital-pdf") chrome(["--no-pdf-header-footer", `--print-to-pdf=${join(out, s.file)}`, url]);
  if (s.kind === "scan-pdf") {
    const wrap = join(tmp, `${s.id}-wrap.html`);
    writeFileSync(wrap, `<!doctype html><style>@page{size:794px 1123px;margin:0}html,body{margin:0}img{display:block;width:794px;height:1123px}</style><img src="${pathToFileURL(png).href}">`);
    chrome(["--no-pdf-header-footer", `--print-to-pdf=${join(out, s.file)}`, pathToFileURL(wrap).href]);
  }
  // Small thumbnail for the sample cards
  execFileSync("sips", ["-Z", "420", "-s", "format", "jpeg", "-s", "formatOptions", "70", png, "--out", join(out, `${s.id}-thumb.jpg`)], { stdio: "ignore" });
  console.log(`✓ ${s.id} → ${s.file}`);
}
writeFileSync(join(root, "samples-src/boxes.json"), JSON.stringify(boxes, null, 1) + "\n");
console.log("✓ samples-src/boxes.json");
void readFileSync;
