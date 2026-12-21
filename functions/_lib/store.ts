import type { SarvamExtractResult } from "../../src/core/normalise";
import type { Books } from "../../src/core/types";
import type { Budget, ExtractCache } from "../../src/pipeline";
import { intVar, nowIso, sha256Hex, type Env } from "./env";

export function d1Cache(db: D1Database): ExtractCache {
  return {
    async get(sha, language) {
      const row = await db.prepare("SELECT response FROM extractions WHERE sha256 = ? AND language = ?").bind(sha, language).first<{ response: string }>();
      return row ? (JSON.parse(row.response) as SarvamExtractResult) : null;
    },
    async put(sha, language, res) {
      const pages = res.usage?.pages_succeeded ?? res.usage?.pages_total ?? 1;
      await db.prepare("INSERT OR REPLACE INTO extractions (sha256, language, response, pages, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(sha, language, JSON.stringify(res), pages, nowIso()).run();
    },
  };
}

/** Daily page budget: overall and per visitor (IP hashed with the day, never stored raw). */
export async function d1Budget(env: Env, req: Request): Promise<Budget> {
  const day = nowIso().slice(0, 10);
  const ip = req.headers.get("cf-connecting-ip") ?? "local";
  const visitor = (await sha256Hex(`${day}:${ip}:ledgerline`)).slice(0, 24);
  const maxDay = intVar(env.LIVE_PAGES_PER_DAY, 60);
  const maxVisitor = intVar(env.LIVE_PAGES_PER_VISITOR_PER_DAY, 10);
  return {
    async reserve(pages) {
      const rows = await env.DB.prepare("SELECT visitor, pages FROM usage WHERE day = ? AND visitor IN ('*', ?)").bind(day, visitor).all<{ visitor: string; pages: number }>();
      const all = rows.results.find((r) => r.visitor === "*")?.pages ?? 0;
      const mine = rows.results.find((r) => r.visitor === visitor)?.pages ?? 0;
      if (all + pages > maxDay) return `Today's live budget (${maxDay} pages) is used up. Samples still work; live reading resets at midnight UTC.`;
      if (mine + pages > maxVisitor) return `You've used today's ${maxVisitor} live pages. Samples and re-checks still work.`;
      await env.DB.batch([
        env.DB.prepare("INSERT INTO usage (day, visitor, pages) VALUES (?, '*', ?) ON CONFLICT (day, visitor) DO UPDATE SET pages = pages + excluded.pages").bind(day, pages),
        env.DB.prepare("INSERT INTO usage (day, visitor, pages) VALUES (?, ?, ?) ON CONFLICT (day, visitor) DO UPDATE SET pages = pages + excluded.pages").bind(day, visitor, pages),
      ]);
      return null;
    },
  };
}

/** Invoices this workspace already approved: the duplicate check reads these. */
export async function bookedFor(db: D1Database, workspace: string): Promise<Books["booked"]> {
  const rows = await db.prepare("SELECT supplier_gstin, invoice_number, created_at FROM checks WHERE workspace = ? AND decision IN ('approve_pay', 'approve_split') AND supplier_gstin IS NOT NULL")
    .bind(workspace).all<{ supplier_gstin: string; invoice_number: string; created_at: string }>();
  return rows.results.map((r) => ({ supplierGstin: r.supplier_gstin, invoiceNumber: r.invoice_number ?? "", at: r.created_at }));
}

export async function audit(db: D1Database, checkId: string, workspace: string, actor: string, action: string, detail: unknown): Promise<void> {
  await db.prepare("INSERT INTO audit (check_id, workspace, at, actor, action, detail) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(checkId, workspace, nowIso(), actor, action, detail === undefined ? null : JSON.stringify(detail)).run();
}
