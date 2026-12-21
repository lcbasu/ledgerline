import { json, problem, workspaceOf, type Env } from "../../../_lib/env";

/** GET /api/checks/:id — the stored check (invoice, match, note, steps) and its audit log. */
export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const ws = workspaceOf(request);
  if (!ws) return problem(400, "workspace", "Missing x-workspace header.");
  const id = String(params.id);
  const row = await env.DB.prepare("SELECT * FROM checks WHERE id = ? AND workspace = ?").bind(id, ws).first<Record<string, unknown>>();
  if (!row) return problem(404, "not_found", "No such check in this workspace.");
  const log = await env.DB.prepare("SELECT at, actor, action, detail FROM audit WHERE check_id = ? AND workspace = ? ORDER BY id").bind(id, ws).all<{ at: string; actor: string; action: string; detail: string | null }>();
  return json({
    ...row,
    steps: JSON.parse(String(row.steps)),
    result: JSON.parse(String(row.result)),
    audit: log.results.map((a) => ({ ...a, detail: a.detail ? JSON.parse(a.detail) : null })),
  });
};
