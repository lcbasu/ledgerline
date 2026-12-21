export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  SARVAM_API_KEY?: string;
  LIVE_PAGES_PER_DAY?: string;
  LIVE_PAGES_PER_VISITOR_PER_DAY?: string;
  MAX_PAGES_PER_INVOICE?: string;
}

export const intVar = (v: string | undefined, d: number): number => {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : d;
};

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export const problem = (status: number, code: string, message: string): Response => json({ error: { code, message } }, status);

const WS = /^[a-z0-9-]{8,64}$/;
export function workspaceOf(req: Request): string | null {
  const w = req.headers.get("x-workspace") ?? new URL(req.url).searchParams.get("ws");
  return w && WS.test(w) ? w : null;
}

export async function sha256Hex(data: ArrayBuffer | string): Promise<string> {
  const buf = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const d = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const nowIso = (): string => new Date().toISOString();
