/// <reference lib="webworker" />
/** Kernel worker: loads replicad + OpenCascade.js on first use, evaluates the timeline, meshes it, exports STEP. */
import type * as RC from 'replicad';
import { evaluateTimeline } from './evaluate';
import { meshResult, stepOf } from './mesh';
import type { KernelRequest } from './client';
import { projectViews } from '../drawing/projectKernel';

const wasmUrl = () => new URL('../../node_modules/replicad-opencascadejs/dist/replicad_single.wasm', import.meta.url).href;
let rc: Promise<typeof RC> | null = null;
const init = () => (rc ??= (async () => {
  const [{ default: opencascade }, mod] = await Promise.all([import('replicad-opencascadejs'), import('replicad')]);
  const OC = await (opencascade as unknown as (o: object) => Promise<unknown>)({ locateFile: () => wasmUrl(), print: () => {}, printErr: () => {} });
  mod.setOC(OC as never);
  return mod;
})());

const post = (msg: unknown, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer);
self.onmessage = async (e: MessageEvent<KernelRequest>) => {
  const { id, kind, shapes, timeline, drawing } = e.data;
  const t0 = performance.now();
  try {
    const r = await init();
    const loadMs = performance.now() - t0;
    const res = evaluateTimeline(r, shapes, timeline);
    if (kind === 'drawing') return post({ id, ok: true, proj: projectViews(r, res, drawing!.bodies, drawing!.views) });
    if (kind === 'step') {
      const buf = await stepOf(r, res).arrayBuffer();
      return post({ id, ok: true, step: buf }, [buf]);
    }
    const out = meshResult(r, res);
    post({ id, ok: true, out, ms: performance.now() - t0, loadMs }, out.bodies.flatMap((b) => [b.position.buffer, b.normal.buffer, b.index.buffer, b.edges.buffer]));
  } catch (err) {
    post({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
