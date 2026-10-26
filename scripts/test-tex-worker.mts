/**
 * Off-main-thread textures (unit, fake Worker pool): a look starts with a 4 × 4 placeholder, then a quarter-size quick
 * pass and the full-size set (quick jobs for every look first, spread over the pool) land in
 * the SAME texture objects (clones see it), each disposed before its source is swapped (so WebGL frees the placeholder's
 * immutable 4 × 4 storage and allocates the real size; without that, the upload failed and looks stayed flat), the
 * view is told to redraw, and a failing worker falls back to building on the main thread.
 */
import { textureSet } from '../src/render/texGen';
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (c) passes++; else fails++; };
const made: FakeWorker[] = [];
const order: { w: number; h: number; id: number }[] = []; // every job any worker received, in order
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null; onerror: ((e: { message: string; preventDefault?: () => void }) => void) | null = null; onmessageerror: (() => void) | null = null;
  sent: { id: number; a: never; w: number; h: number }[] = []; hold = false;
  url: URL | string; opts?: { type?: string };
  constructor(url: URL | string, opts?: { type?: string }) { this.url = url; this.opts = opts; made.push(this); }
  postMessage(msg: { id: number; a: never; w: number; h: number }) {
    this.sent.push(msg); order.push({ w: msg.w, h: msg.h, id: msg.id });
    if (!this.hold) setTimeout(() => { const t = textureSet(msg.a, msg.w, msg.h); this.onmessage?.({ data: { id: msg.id, ...t } }); }, 5);
  }
}
(globalThis as any).Worker = FakeWorker;
(globalThis as any).location = { search: '?texworkers=2', href: 'http://127.0.0.1:5173/?texworkers=2' };
const TM = await import('../src/render/threeMaterials');
const widths: number[] = [];
let redraws = 0; TM.onTexturesReady(() => { redraws++; widths.push((oak.map!.image as { width: number }).width); });
const oak = TM.physicalMaterial('white-oak-flat'), nero = TM.physicalMaterial('marble-nero'), copper = TM.physicalMaterial('copper');
const clone = oak.clone();
ok(made.length === 2 && made.every((W) => String(W.url).endsWith('/texWorker.ts') && W.opts?.type === 'module'), `a pool of module workers from new URL('./texWorker.ts', import.meta.url) (${made.length}, ${String(made[0].url).replace(/^.*\/src\//, 'src/')}, type ${made[0].opts?.type})`);
ok((oak.map!.image as { width: number }).width === 4 && (nero.map!.image as { width: number }).width === 4 && !copper.map && (copper.roughnessMap!.image as { width: number }).width === 4 && order.length === 0, `placeholders first (4 × 4 in the base colour); brushed copper gets a roughness map only; jobs wait for the next task (${order.length} sent)`);
ok(/worker ×2 · 0 ready · 3 building/.test(TM.textureStatus()), `overlay status while building: "${TM.textureStatus()}"`);
const disposedWith: unknown[] = [], placeholderSrc = oak.map!.source;
oak.map!.addEventListener('dispose', () => disposedWith.push(oak.map!.source));
const v0 = oak.map!.version;
for (let i = 0; i < 300 && TM.texturesPending(); i++) await new Promise((r) => setTimeout(r, 10));
const quickN = order.findIndex((o) => o.w >= 256);
ok(order.length === 6 && quickN === 3 && order.slice(0, 3).every((o) => o.w <= 128) && order[0].w === 128 && order[0].h === 32, `quick passes (¼ size: oak ${order[0].w} × ${order[0].h}) for every look go out before any full-size job (${order.map((o) => o.w).join(', ')})`);
ok(new Set(order.slice(0, 2).map((o) => made.findIndex((W) => W.sent.some((m) => m.id === o.id)))).size === 2, 'the first two jobs run on different workers');
ok(widths[0] === 128 && widths.at(-1) === 512, `oak shows its quick textures first, then full size (widths at each redraw: ${widths.join(', ')})`);
const img = oak.map!.image as { width: number; height: number; data: Uint8Array };
let lo = 255, hi = 0; for (let k = 0; k < img.data.length; k += 4) { lo = Math.min(lo, img.data[k]); hi = Math.max(hi, img.data[k]); }
ok(img.width === 512 && img.height === 128 && hi - lo > 40, `oak map after the workers: ${img.width} × ${img.height}, real grain (red ${lo}–${hi})`);
ok((oak.roughnessMap!.image as { width: number }).width === 512 && (oak.bumpMap!.image as { width: number }).width === 512 && (nero.map!.image as { width: number }).width === 512, 'roughness / bump maps and the marble (512²) swapped in too');
ok(disposedWith.length === 2 && disposedWith[0] === placeholderSrc && oak.map!.source !== placeholderSrc, 'each swap disposes the texture with its old source still attached (placeholder, then quick), then gives it the new source (WebGL reallocates the storage)');
ok(oak.map!.version > v0, `texture.needsUpdate set (version ${v0} → ${oak.map!.version})`);
ok(clone.map === oak.map && (clone.map!.image as { width: number }).width === 512, 'clones (selection highlight, inlays, keepers) share the texture objects, so they get the data too');
ok(redraws === 6 && oak.userData.texReady && nero.userData.texReady && copper.userData.texReady, `the view is asked to redraw twice per look, quick and full (${redraws})`);
ok(/worker ×2 · 3 ready · quick 3/.test(TM.textureStatus()), `overlay status after: "${TM.textureStatus()}"`);
// a worker that fails: what's queued is built here (full size only), later looks synchronously
for (const W of made) W.hold = true;
const linen = TM.physicalMaterial('fabric-linen');
await new Promise((r) => setTimeout(r, 5));
ok((linen.map!.image as { width: number }).width === 4 && TM.texturesPending() === 1, 'a fourth look queued on the workers');
made[0].onerror?.({ message: 'module import failed' });
ok((linen.map!.image as { width: number }).width === 512 && TM.texturesPending() === 0, `worker error: the queued look is built on the main thread at full size (${(linen.map!.image as { width: number }).width} px)`);
const walnut = TM.physicalMaterial('walnut');
ok((walnut.map!.image as { width: number }).width === 512 && made.length === 2 && /main thread \(worker failed\)/.test(TM.textureStatus()), `after the failure looks build synchronously, no new worker ("${TM.textureStatus()}")`);
console.log(`\ntex-worker: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
