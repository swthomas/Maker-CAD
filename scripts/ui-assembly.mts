/**
 * Phase 3 UI test (jsdom): components, instances, joints (rigid / revolute / slider with limits), joint drive
 * slider with live interference, interference sweep, live BOM + CSV, exploded view, undo and project v5 — driving
 * the real kernel (Node realm) and real manifold-3d. Also the Oct 13 steering fixes (New hides the recliner panel,
 * duplicate shape ids).
 */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult, stepOf } from '../src/kernel/mesh';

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
w.__kernelEval = async (s: never, t: never) => { evals++; return meshResult(rc, evaluateTimeline(rc, s, t)); };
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
const status = () => asmP().querySelector('.asm-status')!.textContent ?? '';
const asm = () => S().doc.assembly;
const click = (sel: string) => ($(sel) as HTMLElement).click();
for (let i = 0; i < 300 && !w.__csgReadyFlag && !M.lastClashes; i++) await tick(10);

// ——— two bodies on the timeline: base plate 100×40×10 and an arm bar 80×10×10 ———
S().loadShapes([{ id: 'b', kind: 'rect', x: 0, y: 0, w: 100, h: 40 }, { id: 'a', kind: 'rect', x: 200, y: 0, w: 80, h: 10 }]);
S().doc.select('b'); M.runCommand('f-extrude'); await fill({ depth: '10', op: 'new' }); await settle();
S().doc.select('a'); M.runCommand('f-extrude'); await fill({ depth: '10', op: 'new', profile: 'a' }); await settle();
ok(bodies().length === 2, 'two timeline bodies');
ok(/No components yet/.test(asmP().textContent!), 'assembly panel explains how to start');

// ——— components + instances ———
click('[data-asm="component"]'); await tick(0);
ok(/New component/.test(dlg().textContent!), '+ Component opens a dialog');
await fill({ name: 'Base', partNo: 'B-100', material: 'Birch ply' }); await settle();
ok(asm().components.length === 1 && asm().instances.length === 1 && asm().instances[0].grounded, 'component Base + one grounded instance');
ok(view.asm.inst.length === 1 && view.asm.poses.size === 1, 'instance reaches the 3D view (assembly group)');
ok(view.kernel.bodies.length === 1, 'the component’s body is shown via its instance only (not twice)');
ok($('#solid-count').textContent === '2', `footer counts 1 free body + 1 instance (${$('#solid-count').textContent})`);
M.runCommand('asm-component'); await fill({ body: bodies()[1].id, name: 'Arm' }); await settle();
const armComp = asm().components[1].id;
const arm1 = asm().instances[1];
click(`[data-inst="${arm1.id}"] .asm-name`); await fill({ pos: '-200, 15, 10' }); await settle();
ok(asm().instances[1].pos.join() === '-200,15,10', 'click an instance → edit its position');
ok(/No interference/.test(status()), `arm resting on the base: ${status()}`);
click('[data-asm="insert"]'); await fill({ component: armComp, pos: '-200, 15, 30' }); await settle();
ok(asm().instances.length === 3 && asm().instances[2].name === 'Arm:2', 'Insert places a second Arm instance');

// ——— joints ———
click('[data-asm="joint"]'); await fill({ name: 'Pivot', type: 'revolute', parent: asm().instances[0].id, child: arm1.id, origin: '5, 20, 10', axis: 'Z', min: '-90', max: '90', value: '0' }); await settle();
ok(asm().joints.length === 1 && asm().joints[0].type === 'revolute' && asm().joints[0].max === 90, 'revolute joint with limits');
M.runCommand('asm-joint'); await fill({ name: 'Bad', type: 'slider', parent: arm1.id, child: arm1.id }); await tick(0);
ok(!!dlg() && /different instances/.test($('[data-testid="dialog-error"]').textContent!), 'joint dialog refuses parent = child inline');
(dlg().querySelector('[data-dlg="cancel"]') as HTMLButtonElement).click(); await tick(0);
M.runCommand('asm-joint'); await fill({ name: 'Glue', type: 'rigid', parent: arm1.id, child: asm().instances[2].id }); await settle();
ok(asm().joints[1]?.type === 'rigid', 'rigid joint glues Arm:2 to Arm:1');
const tipOf = (id: string) => { const m = view.asm.poses.get(id).elements; return [m[12] + m[0] * 275 + m[4] * 5, m[13] + m[1] * 275 + m[5] * 5]; };

// drive with the slider
const undoBefore = S().doc.canUndo;
const range = $(`[data-drive="${asm().joints[0].id}"]`) as HTMLInputElement;
ok(range.min === '-90' && range.max === '90', 'drive slider spans the joint limits');
const nUndoProbe = JSON.stringify(asm());
range.value = '90'; range.dispatchEvent(new w.Event('input'));
const t = tipOf(arm1.id);
ok(Math.abs(t[0] - 5) < 1e-6 && Math.abs(t[1] - 90) < 1e-6, `dragging the drive swings the arm live (tip ${t.map((x) => x.toFixed(1))})`);
const t2 = tipOf(asm().instances[2].id);
ok(Math.abs(t2[0] - 5) < 1e-6 && Math.abs(t2[1] - 90) < 1e-6, 'the rigidly glued Arm:2 follows');
range.dispatchEvent(new w.Event('change')); await tick(0);
ok(asm().joints[0].value === 90 && undoBefore, 'releasing the drive commits the value');
S().undo(); await tick(0);
ok(JSON.stringify(asm()) === nUndoProbe, 'one Undo returns the joint to 0° (drag = one undo step)');

// interference: sink the arm into the base
click(`[data-inst="${arm1.id}"] .asm-name`); await fill({ pos: '-200, 15, 5' }); await settle();
ok(/Interference: Base:1 ↔ Arm:1 4\.00 cm³/.test(status()) && asmP().querySelector(`[data-inst="${arm1.id}"]`)!.classList.contains('clash'), `live clash status + red row: ${status()}`);
ok(view.asm.clashing.has(arm1.id) && view.asm.clashing.has(asm().instances[0].id), 'clashing instances are highlighted in the 3D view');
click(`[data-sweep="${asm().joints[0].id}"]`); await tick(0);
ok(/Pivot: interference at \d+\/37 positions, -90°…90°/.test($('#hint').textContent!), `sweep: ${$('#hint').textContent}`);
ok(M.lastSweep().steps.length === 37 && M.lastSweep().steps[18].clashes[0].volume > 3990, 'sweep samples 37 positions; worst at 0°');
// slider joint
click(`[data-inst="${arm1.id}"] .asm-name`); await fill({ pos: '-200, 15, 10' }); await settle();
click(`[data-deljoint="${asm().joints[1].id}"]`); await settle();
M.runCommand('asm-joint'); await fill({ name: 'Rail', type: 'slider', parent: asm().instances[0].id, child: asm().instances[2].id, axis: 'X', min: '0', max: '60', value: '20' }); await settle();
const rail = $(`[data-drive="${asm().joints[1].id}"]`) as HTMLInputElement;
rail.value = '60'; rail.dispatchEvent(new w.Event('input'));
ok(Math.abs(view.asm.poses.get(asm().instances[2].id).elements[12] - (-140)) < 1e-6, 'slider drive moves Arm:2 along X (−200 + 60)');
rail.dispatchEvent(new w.Event('change'));
M.runCommand('asm-sweep');
ok(/Pivot: (no interference|interference)/.test($('#hint').textContent!), 'Interference sweep command runs on the first moving joint');

// ——— BOM ———
click('[data-asm="bom"]');
const bomRowsDom = $$('[data-testid="bom"] tr').slice(1).map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent));
ok(!$('[data-testid="bom"]').classList.contains('hidden') && bomRowsDom.length === 2, 'BOM panel shows one row per component');
ok(bomRowsDom[0].join('|') === '1|B-100|Base|1|Birch ply|100 × 40 × 10|40' && bomRowsDom[1][2] === 'Arm' && bomRowsDom[1][3] === '2', `BOM rows: ${bomRowsDom.map((r) => r.join('|')).join(' / ')}`);
const nd = downloads.length;
click('[data-bom="csv"]');
const csvText = downloads.length > nd ? await downloads.at(-1).text() : '';
ok(downloads.at(-1)?.name === 'maker-cad-bom.csv' && /^Item,Part number,Name,Qty/.test(csvText) && /1,B-100,Base,1,Birch ply/.test(csvText), 'Export CSV downloads the BOM');
click(`[data-del="${asm().instances[2].id}"]`); await settle();
ok($$('[data-testid="bom"] tr')[2].querySelectorAll('td')[3].textContent === '1' && asm().joints.length === 1, 'BOM is live: deleting Arm:2 drops the quantity and its joint');

// ——— exploded view ———
const before = view.asm.poses.get(arm1.id).elements[14];
const ex = $('[data-explode]') as HTMLInputElement;
ex.value = '1'; ex.dispatchEvent(new w.Event('input'));
ok(view.asm.poses.get(arm1.id).elements[14] !== before, 'Explode slider pushes instances apart');
ex.value = '0'; ex.dispatchEvent(new w.Event('input')); ex.dispatchEvent(new w.Event('change'));
ok(view.asm.poses.get(arm1.id).elements[14] === before, 'and back to assembled');

// ——— project v5 ———
$('[data-x="save"]').click();
const proj = JSON.parse(await downloads.at(-1).text());
ok(proj.version === 8 && proj.assembly.components.length === 2 && proj.assembly.joints[0].name === 'Pivot', 'project v5 saves the assembly');

// ——— steering fixes ———
// duplicate shape ids never reach the solver
S().loadShapes([{ id: 'dup', kind: 'rect', x: 0, y: 100, w: 10, h: 10 }]);
S().loadShapes([{ id: 'dup', kind: 'rect', x: 30, y: 100, w: 10, h: 10 }]);
const ids = S().state.shapes.map((s: any) => s.id);
ok(new Set(ids).size === ids.length && ids.includes('dup'), 'adding a shape with an existing id gives it a fresh id (no solver crash)');
const dupDoc = JSON.parse(JSON.stringify(proj)); dupDoc.shapes.push({ ...dupDoc.shapes[0] });
let crashed = '';
try { S().setDocument({ shapes: dupDoc.shapes, solids: [], selectedId: null, timeline: proj.timeline, assembly: proj.assembly } as never, true); } catch (e) { crashed = String(e); }
const ids2 = S().state.shapes.map((s: any) => s.id);
ok(!crashed && new Set(ids2).size === ids2.length, `loading a document with duplicate ids repairs them (${crashed})`);
// New hides the recliner panel's lever (just the toggle stays) and drops the recliner preview
($('#show-chair') as HTMLInputElement).checked = true; $('#show-chair').dispatchEvent(new w.Event('change'));
$('[data-x="new"]').click(); await tick(0);
ok(!($('#show-chair') as HTMLInputElement).checked && $('#chair-controls').classList.contains('off'), 'New → recliner off, its panel collapses to the toggle');
const css = readFileSync(resolve(repo, 'src/style.css'), 'utf8');
ok(/\.chair-controls\.off \.row, \.chair-controls\.off select \{ display: none; \}/.test(css) && /#lever-readout \{ width: auto;/.test(css), 'CSS: collapsed panel hides the lever rows; readout wraps at full width');
ok(/\.toolbar\.ribbon \{ display: grid; grid-template-columns: auto auto auto auto 1fr;/.test(css) && /\.ribbon-panels \{ grid-column: -2 \/ -1;/.test(css), 'CSS: New / Open / Save get their own auto columns (Open no longer stretches)');
ok(/\.viewcube \{ margin: 20px 22px 24px; \}/.test(css) && /\.vc-bar \{ position: relative; z-index: 3; \}/.test(css), 'CSS: ViewCube buttons sit outside the cube’s iso hit area and above it');
S().undo(); await settle();
ok(asm().components.length === 2, 'Undo after New brings the assembly back');
console.log(`UI assembly: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
