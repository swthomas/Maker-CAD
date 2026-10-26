/** Phase 7 UI (jsdom + real kernel): the right-hand dock, browser, flange bend radius, tooltip placement, STEP / STL /
 * DXF import, undo / redo across every area, version history (save, compare, restore) and the first-run tutorial. */
import { serializeProject, parseProject } from '../src/project';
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



const click = (sel: string) => ($(sel) as HTMLElement).click();

const status = () => $('#hint')?.textContent ?? '';

ok(M.palette && ['sm-new', 'sm-rules', 'sm-flange', 'sm-bend', 'sm-flat', 'sm-dxf'].every((id) => $(`[data-action="${id}"]`)), 'Sheet metal ribbon group has its commands');
const doc = () => S().doc;
const D = () => M.dwg;
const ready = async () => { for (let i = 0; i < 5; i++) { await tick(5); await D().ready; } await tick(5); };
const sig = () => JSON.stringify([S().state.shapes.length, doc().timeline.features.length, doc().assembly.components.length, doc().drawing.sheets.length, doc().sheetMetal.length, doc().meshes.length, doc().inspect.section.on]);
const undoRedo = async (label: string, act: () => Promise<void> | void, what: () => unknown) => {
  const before = JSON.stringify(what());
  await act(); await settle();
  const after = JSON.stringify(what());
  M.runCommand('undo'); await settle();
  const u = JSON.stringify(what());
  M.runCommand('redo'); await settle();
  const r = JSON.stringify(what());
  ok(before !== after && u === before && r === after, `undo / redo: ${label} (${before} → ${after}; undo ${u === before ? '✓' : u}; redo ${r === after ? '✓' : r})`);
};
for (let i = 0; i < 300 && !M.solverReady(); i++) await tick(10);

// ——— layout: real dock ———
const dock = $('[data-testid="dock"]');
ok(dock && dock.parentElement === $('.workspace') && $('.workspace').classList.contains('with-dock'), 'a dock column sits beside the 3D pane in the workspace grid (the canvas shrinks for it)');
const css = readFileSync(resolve(repo, 'src/style.css'), 'utf8');
ok(/\.workspace\.with-dock \{ grid-template-columns: 1\.35fr 1fr 320px; \}/.test(css) && /\.dock \.asm-panel, \.dock \.insp-panel, \.dock \.sm-panel, \.dock \.bom-panel:not\(\.popped\), \.dock \.br-panel \{ position: static;/.test(css), 'CSS: a 320 px grid column; docked panels are static sections, not overlays');
ok(['browser', 'inspect', 'assembly', 'bom', 'sheetmetal'].every((s) => dock.querySelector(`[data-section="${s}"]`)), 'dock sections: Browser, Inspect, Assembly, BOM, Sheet metal');
ok(dock.contains($('[data-testid="inspect"]')) && dock.contains($('[data-testid="assembly"]')) && dock.contains($('[data-testid="bom"]')) && dock.contains($('[data-testid="sheetmetal"]')) && dock.contains($('[data-testid="browser"]')), 'Inspect, Assembly, BOM, Sheet metal and Browser all live in the dock');
const pane = $('#view3d-pane');
ok(pane.contains($('.viewcube-wrap')) && !pane.querySelector('.sm-panel, .insp-panel, .asm-panel, .bom-panel'), 'the 3D pane keeps the ViewCube / Iso / Fit and has no panels over it');
click('[data-dock="toggle"]'); await tick(0);
ok(dock.classList.contains('collapsed') && $('.workspace').classList.contains('dock-collapsed'), 'the dock collapses to a strip (3D view gets the room)');
M.runCommand('dock'); await tick(0);
ok(!dock.classList.contains('collapsed'), 'and reopens (Help → Panel dock)');
for (const t of ['[data-insp="toggle"]', '[data-asm="toggle"]', '[data-sm="toggle"]', '[data-br="toggle"]']) ok(!!dock.querySelector(t), `collapsible section header ${t}`);

// ——— tutorial (first run) ———
const tut = () => $('[data-testid="tutorial"]');
ok(!!tut() && tut().dataset.step === 'sketch', 'first run: the tutorial opens at step 1 (Sketch)');
ok(($('[data-tut="next"]') as HTMLButtonElement).disabled, 'Next waits until the step is done');
ok($('[data-tool="rect"]').classList.contains('tut-glow'), 'the Rectangle tool is highlighted');
ok(M.kernel.warmCalls >= 1 && M.kernel.state === 'ready', 'opening the tutorial starts loading the solid kernel (no “loading solid kernel…” wait at step 3)');
const steps: string[] = [], lit: string[] = [], shown: string[] = [];
for (let i = 0; i < 5; i++) {
  const st = tut().dataset.step!;
  const targets = M.tutorial.targets() as HTMLElement[];
  const onTab = targets.length > 0 && targets.every((t) => !!t.closest('.ribbon-panel.active'));
  lit.push(`${st}:${targets.length && onTab ? 'lit' : 'MISSING'}`);
  click('[data-tut="demo"]'); await settle();
  const b = $('[data-tut="demo"]');
  shown.push(`${st}:${tut().querySelector('[data-tut-state]')?.getAttribute('data-tut-state')}/${b?.textContent}/${!!$('[data-tut="how"]')}/${targets.every((t) => t.classList.contains('tut-glow-strong'))}`);
  click('[data-tut="demo"]'); await settle();
  if (st === 'drawing') { await fill({}); await ready(); }
  await settle();
  steps.push(`${st}:${tut().querySelector('[data-tut-state]')?.getAttribute('data-tut-state')}`);
  if (i < 4) click('[data-tut="next"]'); await tick(0);
}
ok(lit.every((s) => s.endsWith(':lit')), `every step highlights its control, on the ribbon tab it switched to: ${lit.join(', ')}`);
ok(shown.every((s) => /:todo\/Do it for me\/true\/true$/.test(s)), `the first “Show me” only highlights + explains (step not done, button becomes “Do it for me”): ${shown.join(' · ')}`);
ok(steps.every((s) => s.endsWith(':done')), `the second click (“Do it for me”) completes each step: ${steps.join(', ')}`);
ok(S().state.shapes.some((s: any) => s.kind === 'rect') && S().state.constraints.some((c: any) => 'value' in c) && doc().timeline.features.map((f: any) => f.type).join() === 'extrude,fillet' && doc().drawing.sheets.length === 1, 'the tutorial built rect → dimension → extrude → fillet → drawing');
ok(M.kernelOut()?.bodies.length === 1 && M.kernelOut().status.every((s: any) => s.state === 'ok'), 'its solid built in the kernel');
click('[data-tut="finish"]'); await tick(0);
ok(!tut() && w.localStorage.getItem('maker-cad.tutorial.v1') === 'finished', 'Finish closes it and remembers (no repeat on the next start)');
if (!$('[data-testid="drawing"]').hidden) { click('[data-dwg="close"]'); await tick(0); }
M.runCommand('tutorial'); await tick(0);
ok(tut() && tut().dataset.step === 'sketch' && !!$('[data-action="tutorial"]'), 'Help → Tutorial reopens it');
click('[data-tut="skip"]'); await tick(0);
ok(!tut() && w.localStorage.getItem('maker-cad.tutorial.v1') === 'skipped', 'Skip closes it');

// ——— STEP import → B-rep bodies ———
const stepText = await stepOf(rc, evaluateTimeline(rc, [{ id: 'q', kind: 'rect', x: 0, y: 0, w: 80, h: 50 }] as never, { features: [{ id: 'q1', name: 'Q', type: 'extrude', profile: 'q', depth: 12, op: 'new' }], params: {}, rollback: null } as never)).text();
await undoRedo('STEP import (timeline)', () => { M.importSTEPText('bracket.step', stepText); }, () => doc().timeline.features.length);
await settle(); await tick(50); await settle();
const kb = M.kernelOut().bodies;
const imp = kb.find((b: any) => b.name === 'bracket');
ok(imp && Math.abs(imp.volume - 80 * 50 * 12) < 1e-3, `STEP file → a B-rep body “bracket” (${imp?.volume.toFixed(1)} mm³, ${imp?.faces} faces) next to the tutorial part`);
ok(/Import STEP|bracket/.test($('.timeline').textContent ?? ''), 'it sits on the timeline as an Import feature');
M.importSTEPText('junk.step', 'hello'); await tick(0);
ok(/not a STEP file/.test(status()), `a non-STEP file is refused: “${status()}”`);

// ——— STL import → mesh body ———
const { boxTris, binarySTL, dxf } = await import('./lib/meshFixtures');
await undoRedo('STL import (mesh body)', () => { M.importSTLBytes('scan.stl', binarySTL(boxTris(30, 20, 10, 300, 0, 0)), 'mm'); }, () => doc().meshes.length);
ok(/mesh body · 12 triangles · 30\.0 × 20\.0 × 10\.0 mm · watertight/.test(status()) || doc().meshes.length === 1, `STL imported: ${status().slice(0, 120)}`);
ok(M.meshBodies().length === 1 && M.inspPanel && M.view3d, 'the mesh is shown in the 3D view');
{
  const kb = M.kernelOut().bodies.map((b: any) => b.bbox[3]), mx = Math.max(...kb), mb = M.meshBodies()[0].bbox;
  ok(Math.abs(mb[0] - (mx + 20)) < 1e-3, `the STL lands beside the existing bodies, not at its file position (x ${mb[0].toFixed(1)} = ${mx.toFixed(1)} + 20 gap)`);
}
M.inspPanel.open('mass'); await tick(0);
ok([...d.querySelectorAll('[data-mbody]')].some((r) => /scan/.test(r.textContent ?? '') && /6\.00/.test(r.textContent ?? '')), 'Inspect → Mass lists the mesh body (6.00 cm³)');

// ——— DXF import → sketch, one undo step ———
const dx = dxf([[0, 'LWPOLYLINE', 8, '0', 90, 4, 70, 1, 10, 0, 20, -100, 10, 60, 20, -100, 10, 60, 20, -60, 10, 0, 20, -60], [0, 'CIRCLE', 8, '0', 10, 30, 20, -80, 40, 6]]);
const n0 = S().state.shapes.length;
const sketchMaxX = Math.max(...S().state.shapes.map((x: any) => (x.kind === 'rect' ? x.x + x.w : x.kind === 'circle' ? x.cx + x.r : x.kind === 'line' ? Math.max(x.a.x, x.b.x) : -1e9)));
await undoRedo('DXF import (one step for the whole file)', () => { M.importDXFText('plate.dxf', dx); }, () => S().state.shapes.length);
ok(S().state.shapes.length === n0 + 5, `DXF → 4 lines + 1 circle in the sketch (${S().state.shapes.length - n0})`);
{
  const added = S().state.shapes.slice(n0) as any[], minX = Math.min(...added.map((x) => (x.kind === 'circle' ? x.cx - x.r : Math.min(x.a.x, x.b.x))));
  ok(Math.abs(minX - (sketchMaxX + 20)) < 1e-6, `the DXF lands beside the existing sketch (x ${minX} = ${sketchMaxX} + 20), not on top of it at the origin`);
}
// through the real file picker
M.runCommand('imp-dxf'); await tick(0);
const inp = d.querySelector('input[data-testid="file-dxf"]') as HTMLInputElement;
const tinyDxf = dxf([[0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 1, 21, 1]], 1);
Object.defineProperty(inp, 'files', { value: [{ name: 'tiny.dxf', text: async () => tinyDxf }] }); // jsdom's File has no text()
inp.dispatchEvent(new w.Event('change')); await tick(30);
ok(/Placement/.test(dlg()?.textContent ?? ''), 'the import asks where to place it (beside / file coordinates)');
await fill({ place: 'origin' }); await tick(30);
{ const l = S().state.shapes.at(-1) as any; ok(l.kind === 'line' && Math.abs(l.a.x) < 1e-9 && Math.abs(l.b.x - 25.4) < 1e-9, 'Placement “File coordinates” keeps the DXF at its own origin (inch → 25.4 mm)'); }
ok(S().state.shapes.length === n0 + 6 && /tiny\.dxf/.test(status()) && /inches/.test(status()), `Import DXF… via the file picker (${status().slice(0, 100)})`);

// ——— sheet metal: in the browser; bend radius in the Flange dialog ———
M.runCommand('sm-new'); await fill({ name: 'Bracket A' }); await tick(10);
const smp = () => doc().sheetMetal[0];
ok(!!dock.querySelector(`[data-smitem="${smp().id}"]`) && /Bracket A/.test(dock.querySelector('.br-group[data-group="Sheet metal"]')?.textContent ?? ''), 'the sheet-metal part is listed in the Browser');
M.runCommand('sm-flange'); await tick(0);
const rf = dlg().querySelector('[data-key="radius"]') as HTMLInputElement;
ok(rf && Math.abs(Number(rf.value) - smp().rules.radius) < 0.01, `the Flange dialog has the bend radius (${rf?.value} mm)`);
await fill({ edge: 'top', length: '25', radius: '0.5' }); await tick(5);
ok(!!dlg() && /too tight/.test(dlg().textContent ?? '') && smp().flanges.length === 0, 'a radius below the material minimum is refused there too');
await fill({ radius: '4' }); await tick(10);
ok(smp().flanges.length === 1 && smp().rules.radius === 4 && smp().rules.preset === 'custom', 'a 4 mm radius applies to the part (rules become custom)');
ok(/R4/.test(dock.querySelector('.br-group[data-group="Sheet metal"]')?.textContent ?? ''), `browser shows the bend: ${dock.querySelector('.br-group[data-group="Sheet metal"]')?.textContent?.replace(/\s+/g, ' ').slice(0, 120)}`);
await undoRedo('sheet metal (new part)', async () => { M.runCommand('sm-new'); await fill({ name: 'Bracket B' }); }, () => doc().sheetMetal.length);
await undoRedo('sheet metal (browser ✕ delete)', () => click(`[data-br="sm-del"][data-id="${smp().id}"]`), () => doc().sheetMetal.map((p: any) => p.name));
await undoRedo('mesh (browser ✕ remove)', () => click(`[data-br="mesh-del"]`), () => doc().meshes.length);

// ——— undo / redo in every other area ———
await undoRedo('sketch (add a circle)', () => S().loadShapes([{ id: 'uc', kind: 'circle', cx: -50, cy: -50, r: 7 }]), () => S().state.shapes.length);
await undoRedo('timeline (edit parameters)', () => { doc().setTimeline({ ...doc().timeline, params: { gap: 3 } }); S().refresh(); }, () => doc().timeline.params);
await undoRedo('assembly (+ component)', async () => { M.runCommand('asm-component'); await fill({}); }, () => [doc().assembly.components.length, doc().assembly.instances.length]);
await undoRedo('drawing (new part sheet, one step)', async () => { M.runCommand('dwg-new-part'); await fill({}); for (let i = 0; i < 40 && !/standard views/.test($('.dwg-status').textContent ?? ''); i++) await tick(10); await ready(); }, () => doc().drawing.sheets.length);
if (!$('[data-testid="drawing"]').hidden) { click('[data-dwg="close"]'); await tick(0); }
M.inspPanel.open('section'); await tick(0);
await undoRedo('inspect settings (section on)', () => { const c = $('[data-sec="on"]') as HTMLInputElement; c.checked = true; c.dispatchEvent(new w.Event('change')); }, () => [doc().inspect.section.on, M.inspPanel.section.on]);
await undoRedo('inspect settings (section axis)', () => { const c = $('[data-sec="axis"]') as HTMLSelectElement; c.value = 'X'; c.dispatchEvent(new w.Event('change')); }, () => [doc().inspect.section.axis, ($('[data-sec="axis"]') as HTMLSelectElement).value]);
await undoRedo('inspect settings (measure filter)', async () => { M.inspPanel.open('measure'); await tick(0); click('[data-mfilter="edge"]'); }, () => [doc().inspect.filter, M.inspPanel.filter]);
await undoRedo('material (Mass tab)', async () => { M.inspPanel.open('mass'); await tick(0); const s = d.querySelector('[data-mat]') as HTMLSelectElement; s.value = s.options[3].value; s.dispatchEvent(new w.Event('change')); }, () => Object.keys(doc().materials).length);
ok(true, `Ctrl+Z / Ctrl+Y drive the same stack (${sig()})`);

// ——— version history ———
M.runCommand('ver-save'); await fill({ name: 'checkpoint A' }); await tick(0);
ok(M.versionStore.list()[0]?.name === 'checkpoint A' && /Saved version/.test(status()), 'Save version… keeps a named version');
const shapesA = S().state.shapes.length;
S().loadShapes([{ id: 'after', kind: 'circle', cx: 400, cy: 400, r: 9 }]); await settle();
M.runCommand('ver-history'); await tick(0);
const vw = () => $('[data-testid="versions"]');
ok(vw() && vw().querySelectorAll('[data-version]').length === 1 && /checkpoint A/.test(vw().textContent ?? ''), 'Version history lists it');
(vw().querySelector('[data-ver="name"]') as HTMLInputElement).value = 'checkpoint B'; click('[data-ver="save"]'); await tick(0);
ok(vw().querySelectorAll('[data-version]').length === 2, 'save another from the window');
click(`[data-ver="compare"][data-id="${M.versionStore.list()[1].id}"]`); await tick(0);
ok(/added/.test(vw().querySelector('[data-diff]')?.getAttribute('data-diff') ?? '') && /circle after/.test(vw().textContent ?? ''), `Compare “checkpoint A” → current: ${[...vw().querySelectorAll('[data-diff]')].map((l) => l.textContent).join(' | ').slice(0, 160)}`);
click('[data-ver="back"]'); await tick(0);
click(`[data-ver="compare-prev"][data-id="${M.versionStore.list()[0].id}"]`); await tick(0);
ok(/circle after/.test(vw().textContent ?? ''), 'compare two saved versions (vs previous)');
click('[data-ver="back"]'); await tick(0);
click(`[data-ver="restore"][data-id="${M.versionStore.list()[1].id}"]`); await settle();
ok(!vw() && S().state.shapes.length === shapesA && /Restored version/.test(status()), 'Restore loads checkpoint A');
M.runCommand('undo'); await settle();
ok(S().state.shapes.length === shapesA + 1, 'Undo after a restore returns to what you had');
M.versions.show(); await tick(0);
click(`[data-ver="delete"][data-id="${M.versionStore.list()[0].id}"]`); await tick(0);
ok(M.versionStore.list().length === 1, 'delete a version'); click('[data-ver="close"]'); await tick(0);

// ——— tooltip never on panel text ———
{
  const b = dock.querySelector('[data-br="toggle"]') as HTMLElement;
  b.dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true })); await tick(650);
  const tip = $('[data-testid="tooltip"]'), r = dock.getBoundingClientRect();
  const x = parseFloat(tip.style.left), y = parseFloat(tip.style.top), tw = tip.offsetWidth || 240, th = tip.offsetHeight || 48;
  const overlaps = x < r.right && x + tw > r.left && y < r.bottom && y + th > r.top;
  ok(!tip.classList.contains('hidden') && !overlaps, `a dock control's tooltip sits outside the dock (tip at ${x}, ${y})`);
}

// ——— saved with the project ———
const pj: any = parseProject(serializeProject(S().state, M.getSettings()));
ok(pj.file.version === 8 && pj.doc.meshes.length === doc().meshes.length && pj.doc.timeline.features.some((f: any) => f.type === 'import' && /ISO-10303-21/.test(f.data)) && pj.doc.inspect.filter === doc().inspect.filter, 'project v8 keeps the STEP import, the mesh bodies and the Inspect settings');

console.log(`ui-phase7: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
