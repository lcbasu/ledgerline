import { json, problem, workspaceOf, type Env } from "../../../_lib/env";
import { audit } from "../../../_lib/store";

const ACTIONS = ["approve_split", "approve_pay", "hold", "reject", "note_approved"] as const;
type Action = (typeof ACTIONS)[number];

/** POST /api/checks/:id/decision {action, note?} — a person approves, holds or rejects; logged. */
export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const ws = workspaceOf(request);
  if (!ws) return problem(400, "workspace", "Missing x-workspace header.");
  let body: { action?: string; note?: string; language?: string; reason?: string };
  try { body = await request.json(); } catch { return problem(400, "json", "Send JSON."); }
  const action = body.action as Action;
  if (!ACTIONS.includes(action)) return problem(400, "action", `action must be one of ${ACTIONS.join(", ")}`);
  const id = String(params.id);
  const row = await env.DB.prepare("SELECT outcome, decision, pay_now_paise, hold_paise FROM checks WHERE id = ? AND workspace = ?").bind(id, ws).first<{ outcome: string; decision: string | null; pay_now_paise: number; hold_paise: number }>();
  if (!row) return problem(404, "not_found", "No such check in this workspace.");
  if (action !== "note_approved") {
    if (row.decision) return problem(409, "decided", `Already decided: ${row.decision}.`);
    if (action === "approve_split" && !(row.pay_now_paise > 0 && row.hold_paise > 0)) return problem(409, "no_split", "Nothing to split on this invoice.");
    await env.DB.prepare("UPDATE checks SET decision = ? WHERE id = ? AND workspace = ?").bind(action, id, ws).run();
  }
  const detail = action === "note_approved"
    ? { language: body.language ?? null, chars: (body.note ?? "").length, note: (body.note ?? "").slice(0, 4000) }
    : { payNowPaise: action === "approve_split" ? row.pay_now_paise : action === "approve_pay" ? row.pay_now_paise + row.hold_paise : 0, holdPaise: row.hold_paise, reason: body.reason?.slice(0, 500) ?? null };
  await audit(env.DB, id, ws, "you", action, detail);
  return json({ ok: true, decision: action === "note_approved" ? row.decision : action });
};
