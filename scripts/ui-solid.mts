/**
 * Phase 2 UI test (jsdom): the real app bundle drives the real B-rep kernel (replicad/OpenCascade in the Node
 * realm via the client stub). Covers the timeline (add, edit, suppress, rollback, reorder, delete, parameters,
 * sketch re-edit, undo), every solid feature, solid STEP, the ViewCube / view & navigation presets, the
 * pattern dialog and constraint-glyph clustering.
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
const PI = Math.PI;
const near = (a: number, b: number, rel = 3e-3) => Math.abs(a - b) <= rel * Math.max(1, Math.abs(b));
const settle = async () => { await tick(80); for (let i = 0; i < 400 && /rebuilding|loading/.test($('.tl-info').textContent ?? ''); i++) await tick(10); await tick(5); };
const bodies = () => (M.kernelOut()?.bodies ?? []) as { id: string; name: string; volume: number; faces: number }[];
const vol = (i = 0) => bodies()[i]?.volume ?? NaN;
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
const chip = (name: string) => $$('.tl-chip').find((c) => c.querySelector('.tl-name')?.textContent === name)!;
const chipMenu = async (name: string, id: string) => {
  chip(name).dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 100, clientY: 100 }));
  $$('.ctx-menu li').find((li) => li.dataset.id === id)!.click();
  await settle();
};

// ——— Phase 1 follow-up: pattern dialog ———
S().loadShapes([{ id: 'pc', kind: 'circle', cx: 400, cy: 300, r: 4 }]);
S().doc.select('pc'); S().refresh();
M.runCommand('pattern-rect');
await tick(0);
ok(!!dlg() && /Rectangular pattern/.test(dlg().textContent!), 'Rect pattern opens a dialog (no prompt())');
await fill({ nx: '0' });
ok(!!dlg() && /whole numbers/.test($('[data-testid="dialog-error"]').textContent!), 'bad input → inline message, dialog stays open');
await fill({ nx: '3', ny: '2', dx: '20', dy: '20' });
ok(!dlg() && S().state.shapes.filter((s: any) => s.kind === 'circle' && s.r === 4).length === 6, 'dialog OK → 3×2 pattern');
S().doc.select('pc'); M.runCommand('pattern-circ'); await tick(0);
(dlg().querySelector('[data-dlg="cancel"]') as HTMLButtonElement).click(); await tick(0);
ok(!dlg() && S().state.shapes.length === 6, 'circular pattern dialog: Cancel changes nothing');
S().doc.select('pc'); M.runCommand('pattern-circ'); await fill({ n: '4', cx: '400', cy: '260', deg: '360' });
ok(S().state.shapes.length === 9, 'circular pattern dialog → 3 more copies');
for (const s of S().state.shapes) S().doc.select(s.id, true);
S().deleteSelected();

// ——— Phase 1 follow-up: glyph clustering ———
{
  const canvas = $('.sketch-canvas');
  const ptr = (type: string, p: { x: number; y: number }) => canvas.dispatchEvent(new w.PointerEvent(type, { clientX: p.x, clientY: p.y, button: 0, bubbles: true }));
  const key = (el: Element, k: string) => el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true }));
  S().setTool('polygon');
  ptr('pointermove', S().toScreen({ x: 0, y: 0 })); key(canvas, '4');
  const ins = $$('.dim-hud input') as HTMLInputElement[]; ins[0].value = '40'; ins[1].value = '8';
  ins[0].dispatchEvent(new w.Event('input')); key(ins[0], 'Enter');
  S().setTool('select'); S().doc.select(null as never); S().refresh();
  const clusters: Map<string, string[]> = S().clusters;
  const cl = [...clusters.values()][0] ?? [];
  ok(clusters.size === 1 && cl.length >= 8, `busy octagon's constraint glyphs collapse to one badge (${cl.length} shapes)`);
  const lineId = S().state.shapes.find((s: any) => s.kind === 'line').id;
  S().doc.select(lineId); S().refresh();
  ok(S().clusters.size === 0, 'selecting one of its shapes expands the glyphs');
  S().doc.select(null as never); S().hoverId = lineId; S().refresh();
  ok(S().clusters.size === 0, 'hovering a shape expands them too');
  S().hoverId = null; S().refresh();
  ok(S().clusters.size === 1, 'and they collapse again afterwards');
  for (const s of S().state.shapes) S().doc.select(s.id, true);
  S().deleteSelected();
}

// ——— timeline: parameters + extrude ———
ok(/No features yet/.test($('[data-testid="timeline"]').textContent!), 'empty timeline explains what to do');
S().loadShapes([{ id: 'r', kind: 'rect', x: 0, y: 0, w: 100, h: 60 }, { id: 'c', kind: 'circle', cx: 50, cy: 30, r: 10 }, { id: 'ax', kind: 'line', a: { x: 200, y: 0 }, b: { x: 200, y: 10 } }, { id: 'p2', kind: 'rect', x: 210, y: 0, w: 20, h: 40 }]);
($('[data-tl="params"]') as HTMLButtonElement).click();
await fill({ p: 'thick = 18; r = 5' });
ok(JSON.stringify(S().doc.timeline.params) === '{"thick":18,"r":5}', 'Parameters dialog sets thick and r');
S().doc.select('r'); S().refresh();
M.runCommand('f-extrude'); await fill({ depth: 'thick*2' }, false);
ok(dlg().querySelector<HTMLSelectElement>('[data-key="profile"]')!.value === 'r', 'extrude dialog defaults to the selected profile');
await fill({ depth: 'thick' });
await settle();
ok(bodies().length === 1 && near(vol(), (6000 - PI * 100) * 18), `Extrude (depth = thick) builds a real solid with the inner circle as a hole (${vol().toFixed(0)})`);
ok(!!view.kernel && view.kernel.bodies[0].index.length > 100, 'kernel mesh reaches the 3D view');
ok($('#solid-count').textContent === '1', `footer Solids counts timeline bodies (${$('#solid-count').textContent})`);
ok(view.kernelFrames === 1, 'the first timeline body is framed in the 3D view');
ok(chip('Extrude 1') && /\b1 body\b|1 body/.test($('.tl-info').textContent!), `timeline chip + status (${$('.tl-info').textContent})`);

// ——— cut / fillet / chamfer / hole ———
S().doc.select('c'); M.runCommand('f-extrude'); await fill({ op: 'cut', depth: '5', profile: 'c' }); await settle();
ok(bodies().length === 1 && near(vol(), (6000 - PI * 100) * 18), 'Extrude cut of the (already open) hole changes nothing harmful');
M.runCommand('f-fillet'); await tick(0);
ok(dlg().querySelector<HTMLSelectElement>('[data-key="edges"]')!.value === 'all', 'Fillet defaults to All edges');
await fill({ radius: 'r', edges: 'vertical' }); await settle();
ok(bodies()[0].faces > 7 && vol() < (6000 - PI * 100) * 18, `Fillet r = parameter rounds the vertical edges (${bodies()[0].faces} faces)`);
M.runCommand('f-chamfer'); await fill({ distance: '1', edges: 'top' }); await settle();
const vChamf = vol();
ok(!$$('.tl-chip.error').length, 'Chamfer top edges after the fillet: no errors');
S().doc.select(null as never); S().refresh();
M.runCommand('f-hole'); await tick(0);
ok(dlg().querySelector<HTMLInputElement>('[data-key="points"]')!.value === '50,30', `hole defaults to the profile centroid, not 0,0 (${dlg().querySelector<HTMLInputElement>('[data-key="points"]')!.value})`);
(dlg().querySelector('[data-dlg="cancel"]') as HTMLButtonElement).click(); await tick(0);
ok(view.kernelFrames === 1, 'later rebuilds do not yank the camera');
M.runCommand('f-hole'); await fill({ kind: 'counterbore', points: '20,20; 80,20', diameter: '6', cbDiameter: '11', cbDepth: '5' }); await settle();
ok(near(vChamf - vol(), 2 * (PI * 9 * 13 + PI * 30.25 * 5), 1e-2), `two counterbored holes remove the right volume (${(vChamf - vol()).toFixed(1)})`);
M.runCommand('f-hole'); await fill({ kind: 'tapped', points: '20,45', thread: 'M6', depth: '12' }); await settle();
ok(/M6 × 1 tapped 12 deep · tap drill Ø5/.test($('.tl-info').textContent! + (M.kernelOut().notes ?? []).map((n: any) => n.text).join(' ')), 'tapped M6 hole → tap-drill note');
ok(view.kernel.notes?.some((n: any) => n.thread?.r === 3), 'cosmetic thread data goes to the view');

// ——— edit, suppress, rollback, reorder, delete, undo ———
const vFull = vol();
chip('Fillet 1').click(); await tick(0);
ok(dlg().querySelector<HTMLInputElement>('[data-key="radius"]')!.value === 'r', 'clicking a chip re-opens its dialog, pre-filled');
await fill({ radius: '8' }); await settle();
ok(vol() < vFull, 'editing the fillet radius rebuilds (bigger fillet, less volume)');
await chipMenu('Fillet 1', 'tl-suppress');
ok(chip('Fillet 1').classList.contains('suppressed') && vol() > vFull, 'Suppress → chip struck out, fillet removed from the solid');
await chipMenu('Fillet 1', 'tl-suppress');
await chipMenu('Chamfer 1', 'tl-rollback');
ok(chip('Hole 1').classList.contains('rolled') && S().doc.timeline.rollback === 3, 'Roll back to before Chamfer → later features greyed');
const vRolled = vol();
($('[data-tl="roll-end"]') as HTMLButtonElement).click(); await settle();
ok(S().doc.timeline.rollback === null && vol() < vRolled, 'Roll to end → all features again');
await chipMenu('Hole 2', 'tl-up');
ok(S().doc.timeline.features.map((f: any) => f.name).join(',').endsWith('Hole 2,Hole 1'), 'Move earlier reorders features');
await chipMenu('Hole 2', 'tl-delete');
ok(!chip('Hole 2') && S().doc.timeline.features.length === 5, 'Delete removes a feature');
S().undo(); await settle();
ok(!!chip('Hole 2'), 'Undo restores it');
// sketch re-edit drives the timeline
const v0 = vol();
ok(S().doc.updateShape({ id: 'c', kind: 'circle', cx: 50, cy: 30, r: 5 }), 'sketch edit accepted');
S().refresh(); await settle();
ok(vol() > v0, 'editing the sketch (smaller inner circle) rebuilds the solid');
($('[data-tl="params"]') as HTMLButtonElement).click(); await fill({ p: 'thick = 25; r = 5' }); await settle();
ok(vol() > v0 * 1.2, 'changing the thick parameter rebuilds the whole history');
// error
M.runCommand('f-fillet'); await fill({ radius: '80', edges: 'all' }); await settle();
ok($$('.tl-chip.error').length === 1 && /fillet/i.test($('.tl-info').textContent! + $('#hint').textContent!), 'impossible fillet → red chip + plain-language message, model kept');
await chipMenu('Fillet 2', 'tl-delete');

// ——— revolve / mirror / pattern / combine / split / shell ———
S().doc.select('p2'); S().doc.select('ax', true);
M.runCommand('f-revolve'); await fill({ profile: 'p2', axis: 'ax', op: 'new', angle: '360' }); await settle();
ok(bodies().length === 2 && near(vol(1), PI * (900 - 100) * 40), `Revolve the side profile around the axis line → tube (${vol(1).toFixed(0)})`);
const n0 = bodies().length;
M.runCommand('f-mirror'); await fill({ target: bodies()[1].id, plane: 'YZ', offset: '0', merge: false }); await settle();
ok(bodies().length === n0 + 1, 'Mirror → new body');
M.runCommand('f-pattern'); await fill({ target: bodies()[0].id, kind: 'rect', nx: '2', ny: '1', dx: '150', merge: false }); await settle();
ok(bodies().length === n0 + 2, 'Pattern 2× → one more body');
M.runCommand('f-split'); await fill({ target: bodies()[0].id, plane: 'YZ', offset: '50' }); await settle();
ok(bodies().length === n0 + 3, 'Split body at x = 50 → two halves');
M.runCommand('f-combine'); await fill({ target: bodies()[0].id, op: 'join', tools: bodies()[1].name }); await settle();
ok(bodies().length === n0 + 2, 'Combine (join) the halves back');
M.runCommand('f-shell'); await fill({ target: bodies().at(-1)!.id, thickness: '1', openFace: 'top' }); await settle();
ok(!$$('.tl-chip.error').length, 'Shell runs without errors');

// ——— STEP ———
const nd = downloads.length;
M.runCommand('step-brep'); for (let i = 0; i < 200 && downloads.length === nd; i++) await tick(10);
const stepTxt = downloads.length > nd ? await downloads.at(-1).text() : '';
ok(/MANIFOLD_SOLID_BREP/.test(stepTxt) && /CYLINDRICAL_SURFACE/.test(stepTxt) && /\.step$/.test(downloads.at(-1)?.name ?? ''), `Export solid STEP → B-rep file (${downloads.at(-1)?.name})`);

// ——— ViewCube + presets ———
($('[data-view="top"]') as HTMLButtonElement).click();
ok(view.views.at(-1) === 'top', 'ViewCube TOP face → top view');
($('[data-view="iso"]') ?? $('[data-vc="iso"]'))?.click();
M.runCommand('view-front'); M.runCommand('view-home');
ok(view.views.slice(-2).join(',') === 'front,home', `view presets (${view.views.join(',')})`);
const nViews = view.views.length;
($('[data-action3d="fit"]') as HTMLButtonElement).click();
ok(view.fits === 1 && view.views.length === nViews, 'Fit zooms in the current direction (no preset view)');
($('[data-step="right"]') as HTMLButtonElement).click();
ok(view.steps.join() === 'right', 'ViewCube ▶ arrow steps to the adjacent face');
($('[data-nav="pan"]') as HTMLButtonElement).click();
ok(view.nav === 'pan' && $('[data-nav="pan"]').classList.contains('active'), 'nav preset: Pan');
M.runCommand('nav-zoom'); ok(view.nav === 'zoom', 'nav preset: Zoom (command)');
M.runCommand('nav-orbit'); ok(view.nav === 'orbit', 'nav preset: Orbit');

// ——— project v5 keeps the timeline ———
$('[data-x="save"]').click();
const proj = JSON.parse(await downloads.at(-1).text());
ok(proj.version === 8 && proj.timeline?.features?.length > 8 && proj.timeline.params.thick === 25, `project v5 carries the timeline (${proj.version ?? 'n/a'})`);
console.log(`\nkernel evaluations: ${evals}`);
console.log(`UI solid: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
