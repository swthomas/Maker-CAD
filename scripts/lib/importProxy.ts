/**
 * Dev-server import proxy: GET /__import?url=<http(s)://localhost|127.0.0.1[:port]/...> fetches the file server-side so
 * Maker CAD can import from a local site that doesn't send CORS headers. Allowlisted to loopback hosts only, GET only,
 * no redirects, 10 MB cap, 10 s timeout — not an open proxy.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

export const IMPORT_PROXY_PATH = '/__import';
export const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const MAX_BYTES = 10 * 1024 * 1024;

export function checkProxyTarget(raw: string | null): { url: URL } | { error: string; status: number } {
  if (!raw) return { error: 'missing ?url=', status: 400 };
  let u: URL;
  try { u = new URL(raw); } catch { return { error: 'not a valid absolute URL', status: 400 }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: `protocol ${u.protocol} not allowed`, status: 403 };
  if (!ALLOWED_HOSTS.has(u.hostname)) return { error: `host ${u.hostname} is not allowed (only localhost / 127.0.0.1)`, status: 403 };
  if (u.username || u.password) return { error: 'credentials in the URL are not allowed', status: 403 };
  return { url: u };
}

const send = (res: ServerResponse, status: number, body: string, type = 'application/json') => {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
};

export async function handleImportProxy(req: IncomingMessage, res: ServerResponse, fetchFn: typeof fetch = fetch): Promise<void> {
  if (req.method !== 'GET') return send(res, 405, JSON.stringify({ error: 'GET only' }));
  const q = new URL(req.url ?? '', 'http://x').searchParams.get('url');
  const t = checkProxyTarget(q);
  if ('error' in t) return send(res, t.status, JSON.stringify({ error: t.error }));
  try {
    const r = await fetchFn(t.url.href, { redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Accept: 'application/json' } });
    if (r.status >= 300 && r.status < 400) return send(res, 502, JSON.stringify({ error: `upstream redirected (${r.status}) — not followed` }));
    if (!r.ok) return send(res, 502, JSON.stringify({ error: `upstream HTTP ${r.status}` }));
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.byteLength > MAX_BYTES) return send(res, 413, JSON.stringify({ error: 'file larger than 10 MB' }));
    return send(res, 200, new TextDecoder().decode(buf), r.headers.get('content-type') ?? 'application/json');
  } catch (e) {
    return send(res, 502, JSON.stringify({ error: `upstream fetch failed: ${(e as Error).message}` }));
  }
}
