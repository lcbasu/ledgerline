import { sarvamClient } from "../../src/adapters/sarvam";
import { NOTE_LANGUAGES } from "../../src/core/notes";
import type { Invoice, MatchResult } from "../../src/core/types";
import { demoBooks } from "../../src/data/books";
import { draftNote } from "../../src/pipeline";
import { json, problem, workspaceOf, type Env } from "../_lib/env";
import { audit } from "../_lib/store";

/** POST /api/note {checkId, language} — redraft the supplier note with Sarvam 105B in another language. */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const ws = workspaceOf(request);
  if (!ws) return problem(400, "workspace", "Missing x-workspace header.");
  let body: { checkId?: string; language?: string };
  try { body = await request.json(); } catch { return problem(400, "json", "Send JSON."); }
  const language = body.language ?? "";
  if (!NOTE_LANGUAGES[language]) return problem(400, "language", "Unsupported note language.");
  const row = await env.DB.prepare("SELECT result, steps, cost_micros FROM checks WHERE id = ? AND workspace = ?").bind(body.checkId ?? "", ws).first<{ result: string; steps: string; cost_micros: number }>();
  if (!row) return problem(404, "not_found", "No such check in this workspace.");
  const { invoice, match } = JSON.parse(row.result) as { invoice: Invoice; match: MatchResult };
  const sarvam = env.SARVAM_API_KEY ? sarvamClient(env.SARVAM_API_KEY) : null;
  const { note, cost } = await draftNote(match, invoice, demoBooks().buyerName, language, sarvam);
  if (cost.costMicros > 0) {
    const steps = [...JSON.parse(row.steps), { ...cost, label: `Supplier note, redrafted in ${NOTE_LANGUAGES[language]}` }];
    await env.DB.prepare("UPDATE checks SET steps = ?, cost_micros = cost_micros + ? WHERE id = ? AND workspace = ?").bind(JSON.stringify(steps), cost.costMicros, body.checkId, ws).run();
  }
  await audit(env.DB, body.checkId!, ws, "ledgerline", "note_drafted", { language, by: note.by, costMicros: cost.costMicros });
  return json({ note, cost });
};
