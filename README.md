# Ledgerline

Accounts-payable agent for Indian finance teams. It reads a vendor invoice in any Indian language, scanned or photographed, with **Sarvam Document AI**, three-way matches it against the purchase order and goods receipt, checks GST (tax head, arithmetic, GSTR-2B), drafts the supplier note in the supplier's language with **Sarvam 105B**, and shows the **rupee cost of every step**.

FORGE 2027 entry, Track 5: cost-aware back-office agents.

## How a check runs

| Step | What | Cost (Sarvam list price, 21 Dec 2026) |
|---|---|---|
| 1 Read | Sarvam Document AI Extract: 19 fields, each with a page box and confidence | ₹1.00 per page |
| 2 Match | PO · GRN · invoice, GST head and arithmetic, GSTR-2B, vendor bank, duplicates (rules, no model) | ₹0 |
| 3 Draft | Sarvam 105B writes the supplier note, only when the supplier must act; every amount is checked against the facts or the rule-written template is used | ≈ ₹0.03 |
| 4 Approve | A person approves, splits or holds; append-only audit log | ₹0 |

The same file is never paid for twice: extract results are cached by SHA-256. A daily page budget protects the API credit.

## Run it

```sh
npm ci
npm test              # rules, notes, pricing, pipeline, Sarvam client
npm run pages:dev     # builds, then serves app + Pages Functions on http://127.0.0.1:8788
```

Without a key the app runs in **demo mode**: the four sample invoices replay responses in Sarvam's exact result format (synthetic, built from each sample's own layout), priced at list. Your own uploads need the key.

### Sarvam key (owner only)

1. Create an account at sarvam.ai and an API key.
2. Local: copy `.env.example` to `.env` and `.dev.vars.example` to `.dev.vars`, paste the key into both (both files are git-ignored).
3. Production: `npx wrangler@4.45.0 pages secret put SARVAM_API_KEY --project-name ledgerline`
4. Optional: `npm run record` replaces the synthetic sample responses with real recorded ones (₹4).

## Layout

- `src/core/` — pure TypeScript: GSTIN checksum, extraction schema, normaliser, three-way match, notes (Hindi, Tamil, Marathi, English templates), pricing and ROI
- `src/adapters/` — Sarvam client (Doc AI extract jobs, chat completions) and demo fixtures
- `src/pipeline.ts` — read → match → draft, streaming events and measured costs
- `functions/api/` — Cloudflare Pages Functions; D1 for the cache, checks, budget and audit log
- `web/` — Preact UI; pdf.js draws PDFs so citations sit on the page

All suppliers, GSTINs and numbers in the samples are invented. GSTINs pass the GSTN checksum.

Built with help from Claude Code (Anthropic); every change reviewed by the author.

MIT licence.
