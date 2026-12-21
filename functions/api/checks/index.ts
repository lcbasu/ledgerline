import { json, problem, workspaceOf, type Env } from "../../_lib/env";

/** GET /api/checks — this workspace's checked invoices (newest first) and running totals. */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const ws = workspaceOf(request);
  if (!ws) return problem(400, "workspace", "Missing x-workspace header.");
  const rows = await env.DB.prepare(
    `SELECT id, created_at, filename, mime, sample, supplier, invoice_number, total_paise, pay_now_paise, hold_paise, outcome, decision, cost_micros, ms, basis
     FROM checks WHERE workspace = ? ORDER BY created_at DESC LIMIT 200`,
  ).bind(ws).all();
  const t = await env.DB.prepare(
    `SELECT COUNT(*) AS n, SUM(outcome = 'auto_clear') AS cleared, COALESCE(SUM(cost_micros), 0) AS cost, COALESCE(SUM(ms), 0) AS ms,
            SUM(basis = 'live') AS live, SUM(basis = 'cached') AS cached
     FROM checks WHERE workspace = ?`,
  ).bind(ws).first<{ n: number; cleared: number; cost: number; ms: number; live: number; cached: number }>();
  return json({ checks: rows.results, totals: { invoices: t?.n ?? 0, autoCleared: t?.cleared ?? 0, costMicros: t?.cost ?? 0, ms: t?.ms ?? 0, live: t?.live ?? 0, cached: t?.cached ?? 0 } });
};
