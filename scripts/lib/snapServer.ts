/**
 * Dev-only live snapshot loop (vite dev server, loopback only; never in preview or a production build):
 *   POST /__snap/request   body {import?, view?, zoom?, focus?, orbit?, looks?, name?}  → { id }   (CLI: npm run snap)
 *   GET  /__snap/poll      → the next request for a page opened with ?debug=view or ?snap=1 (204: none)
 *   POST /__snap/upload    body {id, png (data URL), overlay, meta}  → saved in media-dev/snaps/<name>.png / .txt
 *   GET  /__snap/status?id=…  → { state: queued | taken | done | error, file?, error? }
 *   GET  /__snap/clients   → { lastPollMsAgo }  (is a tab polling?)
 * The page renders the real WebGL view (the user's browser and GPU) and reads its own canvas.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const SNAP_PATH = '/__snap';
export const SNAP_DIR = resolve(import.meta.dirname ?? '.', '../../media-dev/snaps');
type Req = { id: string; name: string; opts: Record<string, unknown>; state: 'queued' | 'taken' | 'done' | 'error'; file?: string; error?: string; at: number };
const reqs = new Map<string, Req>();
let seq = 0, lastPoll = 0;
/** changes on every dev-server (re)start; the page reloads itself when it sees a new one so the snapshot loop survives restarts */
const BOOT = Date.now().toString(36);
const MAX_BODY = 40 * 2 ** 20;

const json = (res: ServerResponse, code: number, body: unknown) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(body)); };
const loopback = (req: IncomingMessage) => { const a = req.socket.remoteAddress ?? ''; return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'; };
const body = (req: IncomingMessage): Promise<string> => new Promise((ok, bad) => {
  const chunks: Buffer[] = []; let n = 0;
  req.on('data', (c: Buffer) => { n += c.length; if (n > MAX_BODY) { req.destroy(); bad(new Error('too large')); return; } chunks.push(c); });
  req.on('end', () => ok(Buffer.concat(chunks).toString('utf8'))); req.on('error', bad);
});
const safe = (s: string) => s.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80);

export function handleSnap(req: IncomingMessage, res: ServerResponse): void {
  if (!loopback(req)) return json(res, 403, { error: 'loopback only' });
  const url = new URL(req.url ?? '/', 'http://x'), what = url.pathname.slice(SNAP_PATH.length).replace(/^\//, '');
  void (async () => {
    try {
      if (what === 'request' && req.method === 'POST') {
        const opts = JSON.parse((await body(req)) || '{}') as Record<string, unknown>;
        const id = `${Date.now().toString(36)}-${++seq}`, name = safe(String(opts.name ?? `snap-${id}`));
        reqs.set(id, { id, name, opts, state: 'queued', at: Date.now() });
        for (const [k, r] of reqs) if (Date.now() - r.at > 3600_000) reqs.delete(k);
        return json(res, 200, { id, name });
      }
      if (what === 'poll') {
        lastPoll = Date.now();
        res.setHeader('x-snap-boot', BOOT);
        const r = [...reqs.values()].find((x) => x.state === 'queued');
        if (!r) { res.statusCode = 204; res.setHeader('cache-control', 'no-store'); return res.end(); }
        r.state = 'taken';
        return json(res, 200, { id: r.id, name: r.name, ...r.opts });
      }
      if (what === 'upload' && req.method === 'POST') {
        const b = JSON.parse(await body(req)) as { id: string; png?: string; overlay?: string; meta?: unknown; error?: string };
        const r = reqs.get(b.id); if (!r) return json(res, 404, { error: 'unknown id' });
        if (b.error || !b.png) { r.state = 'error'; r.error = b.error ?? 'no image'; return json(res, 200, { ok: false }); }
        mkdirSync(SNAP_DIR, { recursive: true });
        const file = resolve(SNAP_DIR, `${r.name}.png`);
        writeFileSync(file, Buffer.from(b.png.replace(/^data:image\/png;base64,/, ''), 'base64'));
        writeFileSync(resolve(SNAP_DIR, `${r.name}.txt`), `${JSON.stringify({ request: r.opts, meta: b.meta }, null, 1)}\n\n${b.overlay ?? ''}\n`);
        r.state = 'done'; r.file = file;
        return json(res, 200, { ok: true, file });
      }
      if (what === 'status') { const r = reqs.get(url.searchParams.get('id') ?? ''); return r ? json(res, 200, { state: r.state, file: r.file, error: r.error }) : json(res, 404, { error: 'unknown id' }); }
      if (what === 'clients') return json(res, 200, { lastPollMsAgo: lastPoll ? Date.now() - lastPoll : null });
      json(res, 404, { error: 'not found' });
    } catch (e) { json(res, 400, { error: (e as Error).message }); }
  })();
}
