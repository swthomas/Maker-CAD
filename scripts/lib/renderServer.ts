/**
 * Dev-server endpoints for photoreal renders (loopback only, like the import proxy):
 *   POST /__render/jobs?settings=<json>   body = scene .glb  → { id, … }        (queued Blender / Cycles job)
 *   GET  /__render/jobs                   → recent jobs (with render times)
 *   GET  /__render/jobs/<id>              → status { state, progress, frame/frames, sample/samples, etaMs, outputs… }
 *   GET  /__render/jobs/<id>/out/<file>   → a result (PNG / MP4 / frame)
 *   POST /__render/jobs/<id>/cancel
 *   GET  /__render/health                 → { blender: path | null, hdri, machine }
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import { RenderQueue, findBlender, HDRI_DIR, machine, outputPath } from './renderJobs.ts';

export const RENDER_PATH = '/__render';
const MAX_UPLOAD = 400 * 2 ** 20;
const TYPES: Record<string, string> = { '.png': 'image/png', '.mp4': 'video/mp4', '.json': 'application/json', '.glb': 'model/gltf-binary', '.log': 'text/plain' };

// on globalThis: the dev server loads this module through ssrLoadModule and re-evaluates it after src edits
const G = globalThis as { __makerRenderQueue?: RenderQueue };
export const renderQueue = (): RenderQueue => (G.__makerRenderQueue ??= new RenderQueue());

const json = (res: ServerResponse, code: number, body: unknown) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(body)); };
const loopback = (req: IncomingMessage) => { const a = req.socket.remoteAddress ?? ''; return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'; };

export function handleRender(req: IncomingMessage, res: ServerResponse, q: RenderQueue = renderQueue()): void {
  if (!loopback(req)) return json(res, 403, { error: 'Renders run only for this machine (loopback).' });
  const url = new URL(req.url ?? '/', 'http://x');
  const parts = url.pathname.slice(RENDER_PATH.length).split('/').filter(Boolean);
  try {
    if (parts[0] === 'health') return json(res, 200, { blender: findBlender(), hdri: existsSync(HDRI_DIR) ? HDRI_DIR : null, machine: machine() });
    if (parts[0] !== 'jobs') return json(res, 404, { error: 'not found' });
    if (parts.length === 1 && req.method === 'GET') return json(res, 200, q.list().slice(0, 40).map(({ log, ...j }) => j));
    if (parts.length === 1 && req.method === 'POST') {
      let settings: object;
      try { settings = JSON.parse(url.searchParams.get('settings') ?? '{}'); } catch { return json(res, 400, { error: 'settings must be JSON' }); }
      const chunks: Buffer[] = []; let n = 0;
      req.on('data', (c: Buffer) => { n += c.length; if (n > MAX_UPLOAD) { req.destroy(); return; } chunks.push(c); });
      req.on('end', () => {
        try { const j = q.submit(new Uint8Array(Buffer.concat(chunks)), settings); json(res, 202, j); } catch (e) { json(res, 400, { error: (e as Error).message }); }
      });
      return;
    }
    const j = q.get(parts[1]);
    if (!j) return json(res, 404, { error: 'no such render job' });
    if (parts.length === 2 && req.method === 'GET') return json(res, 200, j);
    if (parts[2] === 'cancel' && req.method === 'POST') return json(res, 200, { cancelled: q.cancel(j.id) });
    if (parts[2] === 'out' && req.method === 'GET') {
      const p = outputPath(q, j.id, parts.slice(3).join('/'));
      if (!p) return json(res, 404, { error: 'no such output' });
      res.statusCode = 200; res.setHeader('content-type', TYPES[extname(p)] ?? 'application/octet-stream'); res.setHeader('content-length', statSync(p).size);
      createReadStream(p).pipe(res);
      return;
    }
    return json(res, 404, { error: 'not found' });
  } catch (e) { return json(res, 500, { error: (e as Error).message }); }
}
