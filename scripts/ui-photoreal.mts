/** Photoreal UI (jsdom): display modes, Appearance… picker, Render… dialog → job submit → dock progress → result. */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs'; void stepOf;
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult, stepOf } from '../src/kernel/mesh';
import { projectViews } from '../src/drawing/projectKernel';

const repo = process.cwd();
const req = createRequire(import.meta.url);
const rc = await loadKernelNode();
const bundle = await esbuild.build({
  entryPoints: [resolve(repo, 'src/main.ts')], bundle: true, format: 'iife', write: false, loader: { '.css': 'empty' }, logLevel: 'error', external: ['node:*'],
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /\/extrudeView$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubExtrudeView.ts') }));
    b.onResolve({ filter: /\/manifoldLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubManifoldLoader.ts') }));
    b.onResolve({ filter: /\/solverLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubSolverLoader.ts') }));
    b.onResolve({ filter: /\/kernel\/client$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubKernelClient.ts') }));
  } }],
});
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const dom = new JSDOM('<!doctype html><div id="app"></div>', { pretendToBeVisual: true, runScripts: 'outside-only', url: 'http://localhost/' });
const w = dom.window as unknown as Record<string, any>;
w.__manifoldWasm = readFileSync(resolve(repo, 'node_modules/manifold-3d/manifold.wasm'));
w.__planegcsWasm = w.Uint8Array.from(readFileSync(req.resolve('@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm')));
let evals = 0; void evals;
let kernelDelay = 0;
w.__kernelEval = async (s: never, t: never) => { evals++; const r = meshResult(rc, evaluateTimeline(rc, s, t)); if (kernelDelay) await new Promise((res) => setTimeout(res, kernelDelay)); return r; };
w.__kernelDrawing = async (s: never, t: never, b: never, v: never) => { drawingCalls++; return projectViews(rc, evaluateTimeline(rc, s, t), b, v); };
let drawingCalls = 0;
w.__kernelStep = async (s: never, t: never) => stepOf(rc, evaluateTimeline(rc, s, t)).text();
const noop: any = new Proxy(function () {}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 40 }) : noop), apply: () => noop, set: () => true });
w.HTMLCanvasElement.prototype.getContext = () => noop;
w.HTMLElement.prototype.getBoundingClientRect = function () { return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0 }; };
w.ResizeObserver = class { cb: (x: unknown[]) => void; constructor(cb: (x: unknown[]) => void) { this.cb = cb; } observe() { this.cb([]); } };
w.HTMLCanvasElement.prototype.setPointerCapture = () => {};
w.PointerEvent = class extends w.MouseEvent { pointerId = 1; };
const downloads: any[] = [];
w.URL.createObjectURL = (b: any) => { downloads.push(b); return 'blob:x'; }; w.URL.revokeObjectURL = () => {};
w.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { downloads.at(-1).name = this.download; };
w.structuredClone = structuredClone; w.TextEncoder = TextEncoder; w.Blob = Blob;
w.eval(bundle.outputFiles[0].text);
const d = w.document as Document, $ = (s: string) => d.querySelector(s) as HTMLElement;
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (c) passes++; else fails++; };
const M = w.__maker, S = () => M.sketch();
for (let i = 0; i < 300 && !M.solverReady(); i++) await tick(10);
const settle = async () => { await tick(80); for (let i = 0; i < 400 && /rebuilding|loading/.test($('.tl-info').textContent ?? ''); i++) await tick(10); await tick(5); }; void settle;
const dlg = () => $('[data-testid="dialog"]');
async function fill(vals: Record<string, string | boolean>, submit = true) {
  await tick(0);
  for (const [k, v] of Object.entries(vals)) {
    const el = dlg().querySelector(`[data-key="${k}"]`) as HTMLInputElement;
    if (!el) throw new Error(`no field ${k}`);
    if (el.type === 'checkbox') el.checked = !!v; else el.value = String(v);
    el.dispatchEvent(new w.Event('change', { bubbles: true }));
  }
  if (submit) (dlg().querySelector('[data-dlg="ok"]') as HTMLButtonElement).click();
  await tick(0);
}
const calls: { url: string; method: string; body?: unknown }[] = [];
let polls = 0;
const job = (state: string, progress: number, x: object = {}) => ({ id: 'j1', name: 'ui-test', state, progress, frame: 1, frames: 1, sample: 0, samples: 24, elapsedMs: 0, outputs: [], settings: { mode: 'still', camera: 'front-three-quarter', lighting: 'studio', width: 800, height: 500 }, ...x });
w.fetch = async (u0: string, i: any = {}) => {
  const u = String(u0).split('?')[0];
  calls.push({ url: String(u0), method: i.method ?? 'GET', body: i.body });
  const json = (o: unknown) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
  if (/\/__render\/jobs$/.test(u) && i.method === 'POST') return json(job('queued', 0));
  if (/\/__render\/jobs\/j1$/.test(u)) { polls++; return json(polls < 2 ? job('running', 0.4, { sample: 10, phase: 'Path Tracing' }) : job('done', 1, { sample: 24, elapsedMs: 12300, outputs: ['ui-test.png'] })); }
  if (/\/__render\/jobs$/.test(u)) return json([]);
  return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
};
const V = M.view3d;
ok(calls.length === 0, 'no render-server traffic at startup');
M.runCommand('recliner'); await tick(50);
const items = V.renderItems();
ok(items.length > 50 && items.every((it: any) => it.appearance), `the 3D view lists ${items.length} render items, each with an appearance`);
ok(items.some((it: any) => it.appearance === 'white-oak-qs') && items.some((it: any) => /steel/.test(it.appearance)) && items.some((it: any) => /leather/.test(it.appearance)), 'default looks from the part names: oak, steel, leather');
for (const [cmd, mode] of [['disp-real', 'realistic'], ['disp-edges', 'edges'], ['disp-shaded', 'shaded']]) { M.runCommand(cmd); ok(V.displayMode === mode, `${cmd} → ${mode} display mode`); }
// appearance picker
const target = items.find((it: any) => it.appearance === 'white-oak-qs');
const tid = target.id.replace(/^(body|instance|part|solid):/, '');
M.runCommand('appearance'); await tick(0);
ok(!!dlg() && /Material/.test(dlg().textContent ?? ''), 'Appearance… opens the material picker');
await fill({ target: tid, look: 'brass' });
await tick(20);
ok(M.appearanceOf({ kind: 'chair', id: target.id, name: target.name }) === 'brass' || V.renderItems().find((x: any) => x.id === target.id)?.appearance === 'brass', 'the picked body renders as brass');
ok(S().doc.appearance?.[tid] === 'brass', 'the look is stored on the document');
M.runCommand('undo'); await tick(20);
ok(!S().doc.appearance?.[tid], 'undo removes it (one step)');
// render dialog → submit → progress → result
M.runCommand('render'); await tick(0);
ok(/Photoreal render/.test(dlg()?.textContent ?? '') && /Recline video/.test(dlg().textContent ?? ''), 'Render… opens with the recline-video option (chair visible)');
await fill({ quality: 'draft', name: 'ui test' });
for (let i = 0; i < 100 && !calls.some((c) => c.method === 'POST'); i++) await tick(10);
const post = calls.find((c) => c.method === 'POST');
ok(!!post && /\/__render\/jobs\?settings=/.test(post.url) && JSON.parse(new URLSearchParams(post.url.split('?')[1]).get('settings')!).samples === 24 && (post.body as Uint8Array)?.byteLength > 1000, 'the .glb is POSTed to /__render/jobs with the draft settings');
for (let i = 0; i < 400 && !$('[data-render="result"]'); i++) await tick(20);
const panel = $('[data-testid="render-panel"]');
ok(!!panel && /12\.3 s|12 s/.test(panel.textContent ?? '') && /800×500/.test(panel.textContent ?? '') && /\/__render\/jobs\/j1\/out\/ui-test\.png/.test($('[data-render="result"]')?.getAttribute('src') ?? '') && /finished/.test($('#hint')?.textContent ?? ''), `the dock shows progress then the result (${(panel?.textContent ?? '').replace(/\s+/g, ' ').slice(0, 100)})`);
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
