import { PRICING } from "../../src/core/pricing";
import { intVar, json, type Env } from "../_lib/env";

/** GET /api/health — is live Sarvam on, the rate card in use, and the demo limits. */
export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  let db = false;
  try { await env.DB.prepare("SELECT 1").first(); db = true; } catch { db = false; }
  return json({
    live: Boolean(env.SARVAM_API_KEY),
    db,
    pricing: PRICING,
    limits: {
      pagesPerDay: intVar(env.LIVE_PAGES_PER_DAY, 60),
      pagesPerVisitorPerDay: intVar(env.LIVE_PAGES_PER_VISITOR_PER_DAY, 10),
      maxPagesPerInvoice: intVar(env.MAX_PAGES_PER_INVOICE, 4),
    },
  });
};
