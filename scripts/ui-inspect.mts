/** Phase 4 UI (jsdom + real kernel + real manifold): the Inspect panel (Measure picks → readings and 3D overlay,
 * Section on / slide / flip / axis with capped cuts, Mass properties with the density library, CoG and box, and the
 * interference check across all bodies), plus the Phase 3 polish: BOM width / pop-out, re-fit after explode,
 * Fit centring, obvious empty / collapsed Assembly panel. */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult, stepOf } from '../src/kernel/mesh';
import * as THREE from 'three';
import { insetsFrom, insetFrame } from '../src/viewMath';
import { faceTriangles, edgePolylines } from '../src/inspect/pick';
import { faceInfo, edgeInfo, type Pick, type V3 } from '../src/inspect/measure';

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
let evals = 0;
let kernelDelay = 0;
w.__kernelEval = async (s: never, t: never) => { evals++; const r = meshResult(rc, evaluateTimeline(rc, s, t)); if (kernelDelay) await new Promise((res) => setTimeout(res, kernelDelay)); return r; };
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
const d = w.document as Document, $ = (s: string) => d.querySelector(s) as HTMLElement, $$ = (s: string) => [...d.querySelectorAll(s)] as HTMLElement[];
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (c) passes++; else fails++; };
const M = w.__maker, S = () => M.sketch(), view = w.__view;
for (let i = 0; i < 300 && !M.solverReady(); i++) await tick(10);
const settle = async () => { await tick(80); for (let i = 0; i < 400 && /rebuilding|loading/.test($('.tl-info').textContent ?? ''); i++) await tick(10); await tick(5); };
const bodies = () => (M.kernelOut()?.bodies ?? []) as { id: string; name: string; volume: number; faces: number }[];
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


const asmP = () => $('[data-testid="assembly"]');
const click = (sel: string) => ($(sel) as HTMLElement).click();
for (let i = 0; i < 300 && !w.__csgReadyFlag && !M.lastClashes; i++) await tick(10);



const ins = () => $('[data-testid="inspect"]');
const input = (el: HTMLInputElement, v: string | boolean, ev = 'input') => { if (el.type === 'checkbox') el.checked = !!v; else el.value = String(v); el.dispatchEvent(new w.Event(ev, { bubbles: true })); };
const P = () => M.inspPanel;

// ——— polish: Fit centring (pure maths, three.js camera with the same view offset as the app) ———
{
  const W = 1000, H = 600;
  const collapsedHeader = insetsFrom(W, H, [{ x: 8, y: 476, w: 150, h: 28 }, { x: 0, y: 512, w: 1000, h: 88 }]);
  ok(collapsedHeader.left === 0 && collapsedHeader.right === 0 && collapsedHeader.bottom === 88, `a collapsed panel header no longer counts as covering the whole left side (that shifted Fit right) — ${JSON.stringify(collapsedHeader)}`);
  const open = insetsFrom(W, H, [{ x: 8, y: 204, w: 300, h: 300 }, { x: 0, y: 512, w: 1000, h: 88 }]);
  ok(open.left === 308 && open.bottom === 88, `an open side panel insets its side (${JSON.stringify(open)})`);
  const f = insetFrame(W, H, open, 40);
  const cam = new THREE.PerspectiveCamera(40, W / H, 1, 5000);
  cam.position.set(0, 0, 500); cam.lookAt(0, 0, 0); cam.setViewOffset(W, H, f.offX, f.offY, W, H); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  const p = new THREE.Vector3(0, 0, 0).project(cam), px = ((p.x + 1) / 2) * W, py = ((1 - p.y) / 2) * H;
  const cx = open.left + (W - open.left - open.right) / 2, cy = open.top + (H - open.top - open.bottom) / 2;
  ok(Math.abs(px - cx) < 1e-6 && Math.abs(py - cy) < 1e-6, `the Fit target lands in the centre of the free area (${px.toFixed(1)}, ${py.toFixed(1)}) = (${cx}, ${cy})`);
}

// ——— polish: obvious empty / collapsed Assembly panel ———
const title = () => asmP().querySelector('.asm-title')!.textContent!;
ok(asmP().classList.contains('collapsed') && asmP().classList.contains('empty') && /· empty/.test(title()), `collapsed + empty says so (“${title()}”)`);
click('[data-asm="toggle"]');
ok(!!asmP().querySelector('[data-asm="empty-component"]') && /No components yet/.test(asmP().textContent!), 'opened while empty: a clear empty state with a + Component button');
click('[data-asm="toggle"]');

// model: Block 100×60×20 + Peg Ø20×30
S().loadShapes([{ id: 'blk', kind: 'rect', x: 0, y: 0, w: 100, h: 60 }, { id: 'peg', kind: 'circle', cx: 200, cy: 30, r: 10 }]);
S().doc.select('blk'); M.runCommand('f-extrude'); await fill({ depth: '20' }); await settle();
S().doc.select('peg'); M.runCommand('f-extrude'); await fill({ depth: '30', op: 'new' }); await settle();
for (let i = 0; i < 300 && !M.lastClashes; i++) await tick(10);
ok(bodies().length === 2, `two bodies (${bodies().map((b) => b.name)})`);
const [blk, peg] = M.kernelOut().bodies;
const faceWhere = (b: any, test: (f: ReturnType<typeof faceInfo>) => boolean): Pick => {
  for (let k = 0; k < b.faceGroups.length; k += 3) { const { tri, nrm } = faceTriangles(b, b.faceGroups[k + 2]); const f = faceInfo(tri, nrm); if (test(f)) return { kind: 'face', body: b.id, face: b.faceGroups[k + 2], tri, nrm, p: tri[0] }; }
  throw new Error('no such face');
};

// ——— Measure ———
M.runCommand('insp-measure');
ok(!ins().classList.contains('collapsed') && P().tab === 'measure' && typeof view.pickFn === 'function', 'Inspect → Measure opens the panel and turns on 3D picking');
const top = faceWhere(blk, (f) => !!f.plane && f.plane.n[2] > 0.99 && Math.abs(f.plane.p[2] - 20) < 1e-6);
const bot = faceWhere(blk, (f) => !!f.plane && f.plane.n[2] < -0.99);
view.pickFn(top); await tick(0);
const reading = (l: string) => ins().querySelector(`[data-reading="${l}"]`)?.textContent ?? '';
ok(/Area: 6000\.000 mm²/.test(reading('Area')) && /1: Planar face/.test(ins().textContent!), `one face: its area (${reading('Area')})`);
ok(view.overlay.highlight?.length === 1 && view.overlay.highlight[0].tri?.length > 0, 'the picked face is highlighted in 3D');
view.pickFn(bot); await tick(0);
ok(/20\.000 mm/.test(reading('Plane separation')) && /180\.00°/.test(reading('Angle between normals')), `two faces: separation + angle (${reading('Plane separation')}; ${reading('Angle between normals')})`);
ok(view.overlay.segments?.length === 1 && view.overlay.points?.length === 2, 'the distance is drawn as a dimension line with end points');
const rim = [...edgePolylines(peg).entries()].find(([, pts]) => edgeInfo(pts as V3[]).circle)!;
view.pickFn({ kind: 'edge', body: peg.id, edge: rim[0], pts: rim[1], p: rim[1][0] }); await tick(0);
ok(P().picks.length === 1 && /Radius: 10\.0/.test(reading('Radius')) && /Diameter: 20\.0/.test(reading('Diameter')), `a third pick starts over; arc edge → radius (${reading('Radius')})`);
view.pickFn({ kind: 'point', body: blk.id, p: [0, 0, 0] }); await tick(0);
ok(/Minimum distance/.test(ins().textContent!), 'edge ↔ vertex: minimum distance');
view.pickFn(null); await tick(0);
ok(P().picks.length === 2, 'a click on empty space keeps the measurement');
d.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await tick(0);
ok(P().picks.length === 0 && !view.overlay.points, 'Esc clears the measurement');
click('[data-mfilter="edge"]');
ok(view.pickFilter === 'edge' && $('[data-mfilter="edge"]').classList.contains('on'), 'Edge-only picking');
click('[data-mfilter="any"]');

// ——— Section ———
M.runCommand('insp-section');
ok(view.pickFn === null, 'leaving Measure stops picking');
input($('[data-sec="on"]') as HTMLInputElement, true, 'change'); await tick(0);
ok(view.section?.meshes.length === 2 && view.section.plane.axis === 'Z' && view.section.plane.offset === 15, `section on: both bodies cut at the mid-plane z = ${view.section?.plane.offset}`);
const range = $('[data-sec="offset"]') as HTMLInputElement;
range.focus();
input(range, '10');
const v10 = view.section.meshes.find((m: any) => m.id === blk.id);
ok($('[data-sec="offset"]') === range && view.section.plane.offset === 10, 'dragging the plane keeps the same slider and re-cuts live');
ok(Math.abs(v10.capArea - 6000) < 0.5 && /Cut area 66\.86 cm²|Cut area 6[0-9]\.\d\d cm²/.test(ins().querySelector('.insp-cap')!.textContent!), `capped cut face: block 6000 mm² (+ peg) — ${ins().querySelector('.insp-cap')!.textContent}`);
input(range, '25');
ok(view.section.meshes.find((m: any) => m.id === blk.id).index.length > 0 && view.section.meshes.find((m: any) => m.id === peg.id).capArea > 300, 'plane above the block: block whole, peg cut');
input($('[data-sec="flip"]') as HTMLInputElement, true, 'change');
ok(view.section.plane.flip && view.section.meshes.find((m: any) => m.id === blk.id).index.length === 0, 'Flip keeps the other side (block is gone above z = 25)');
const ax = $('[data-sec="axis"]') as HTMLSelectElement; ax.value = 'X'; ax.dispatchEvent(new w.Event('change', { bubbles: true })); await tick(0);
ok(view.section.plane.axis === 'X' && view.section.plane.offset === 105, `X plane: re-centred on the bodies (${view.section.plane.offset})`);
input($('[data-sec="on"]') as HTMLInputElement, false, 'change'); await tick(0);
ok(view.section === null, 'section off restores the normal bodies');

// ——— Mass properties ———
M.runCommand('insp-mass');
const rows = $$('[data-testid="inspect"] tr[data-mbody]');
ok(rows.length === 2, 'one row per body');
const sel = ins().querySelector(`[data-mat="${blk.id}"]`) as HTMLSelectElement;
ok(sel.value === 'red-oak' && /84\.6 g/.test(rows[0].textContent!), `default red oak: 120 cm³ → 84.6 g (${rows[0].textContent})`);
sel.value = 'mild-steel'; sel.dispatchEvent(new w.Event('change', { bubbles: true })); await tick(0);
const tot = () => ins().querySelector('[data-mass="total"]')!.textContent!;
ok(/942\.0 g/.test(ins().querySelector(`tr[data-mbody="${blk.id}"]`)!.textContent!) && /Total 948\.6 g/.test(tot()), `steel block 942 g; total with the oak peg (${tot()})`);
ok(/Box 210\.0 × 60\.0 × 30\.0 mm/.test(tot()) && /CoG \(5\d\.\d\d, 30\.00, 1\d\.\d\d\) mm/.test(tot()), `box + CoG (${tot()})`);
ok(Array.isArray(view.overlay.cog) && Math.abs(view.overlay.cog[1] - 30) < 1e-3 && !view.overlay.box, 'CoG marker shown in 3D');
input(ins().querySelector('[data-mass="box"]') as HTMLInputElement, true, 'change');
ok(view.overlay.box?.length === 6, 'Show box draws the bounding box');

// ——— Interference across all bodies (instances included) ———
M.runCommand('insp-clash'); await tick(0);
ok(/No interference between 2 bodies/.test(ins().textContent!), 'clear model: no interference');
M.runCommand('asm-component'); await fill({ body: blk.id, name: 'Block' }); await settle();
M.runCommand('asm-insert'); await fill({ pos: '50, 0, 0' }); await settle();
ok(/· 2 parts/.test(title()) || !asmP().classList.contains('collapsed'), `assembly title counts parts (${title()})`);
ok(P().clashes === null, 'moving things invalidates the old result');
click('[data-clash="run"]'); await tick(0);
ok(/Block:1 ↔ Block:2 · 60\.00 cm³/.test(ins().textContent!) && view.overlay.clash?.length === 1, `clash found and its overlap solid drawn (${ins().querySelector('.insp-clash')?.textContent})`);
ok(P().mass.length === 3, 'mass table follows the bodies on screen (2 instances + peg)');

// ——— BOM pop-out, explode re-fit ———
asmP().classList.contains('collapsed') && click('[data-asm="toggle"]');
M.runCommand('asm-bom');
ok(!$('[data-testid="bom"]').classList.contains('hidden') && $('[data-testid="bom"]').parentElement?.dataset.section === 'bom', 'docked BOM shows as its own full-width section in the dock (Size fits)');
click('[data-bom="pop"]');
const bom = $('[data-testid="bom"]');
ok(bom.classList.contains('popped') && bom.parentElement !== asmP() && /⇲ Dock/.test(bom.textContent!), 'Pop out moves the BOM into a wide panel across the view');
ok(!!bom.querySelector('td.bom-size'), 'Size column cells are styled not to wrap');
click('[data-bom="pop"]');
ok($('[data-testid="bom"]').parentElement?.dataset.section === 'bom', 'Dock puts it back into the dock section');
const fits = view.fits;
const ex = $('[data-explode]') as HTMLInputElement;
input(ex, '1'); ok(view.fits === fits, 'no re-fit mid-drag');
input(ex, '1', 'change');
ok(view.fits === fits + 1, 're-fit after explode (on release)');
console.log(`UI inspect (phase 4): ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
