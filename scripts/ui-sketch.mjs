/**
 * Phase 1 UI test: bundles src/main.ts with the real planegcs solver (3D view + CSG stubbed) and drives the new
 * sketch tools and UX shell in jsdom: ribbon groups, tooltips, command search, cheat sheet, context menu,
 * constraint commands, typed polygon/slot dimensions, constraint-state colouring status and project v3 save.
 */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(import.meta.url);
const bundle = await esbuild.build({
  entryPoints: [resolve(repo, 'src/main.ts')], bundle: true, format: 'iife', write: false,
  loader: { '.css': 'empty' }, logLevel: 'error', external: ['node:*', 'fs', 'path', 'module', 'url'],
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /\/extrudeView$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubExtrudeView.ts') }));
    b.onResolve({ filter: /\/manifoldLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubManifoldLoader.ts') }));
    b.onResolve({ filter: /\/solverLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubSolverLoader.ts') }));
  } }],
});
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const dom = new JSDOM('<!doctype html><div id="app"></div>', { pretendToBeVisual: true, runScripts: 'outside-only', url: 'http://localhost/' });
const w = dom.window;
w.__manifoldWasm = readFileSync(resolve(repo, 'node_modules/manifold-3d/manifold.wasm'));
w.__planegcsWasm = w.Uint8Array.from(readFileSync(req.resolve('@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm')));
const noop = new Proxy(function () {}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 40 }) : noop), apply: () => noop, set: () => true });
w.HTMLCanvasElement.prototype.getContext = () => noop;
w.HTMLElement.prototype.getBoundingClientRect = function () { return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0 }; };
w.ResizeObserver = class { constructor(cb) { this.cb = cb; } observe() { this.cb([]); } };
w.HTMLCanvasElement.prototype.setPointerCapture = () => {};
w.PointerEvent = class extends w.MouseEvent { constructor(t, o = {}) { super(t, o); this.pointerId = 1; } };
const downloads = [];
w.URL.createObjectURL = (b) => { downloads.push(b); return 'blob:x'; }; w.URL.revokeObjectURL = () => {};
w.HTMLAnchorElement.prototype.click = function () { downloads.at(-1).name = this.download; };
w.structuredClone = structuredClone; w.TextEncoder = TextEncoder; w.Blob = Blob;
w.eval(bundle.outputFiles[0].text);
const d = w.document, $ = (s) => d.querySelector(s), $$ = (s) => [...d.querySelectorAll(s)];
let fails = 0, passes = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (c) passes++; else fails++; };
const M = w.__maker, S = () => M.sketch();
for (let i = 0; i < 300 && !M.solverReady(); i++) await tick(10);
ok(M.solverReady(), `constraint solver (planegcs WASM) loads in the app (${$("#hint").textContent.slice(0, 120)})`);
const canvas = $('.sketch-canvas');
const at = (x, y) => S().toScreen({ x, y });
const ptr = (type, p, extra = {}) => canvas.dispatchEvent(new w.PointerEvent(type, { clientX: p.x, clientY: p.y, button: 0, bubbles: true, ...extra }));
const click = (p) => { ptr('pointermove', p); ptr('pointerdown', p); ptr('pointerup', p); };
const key = (el, k, o = {}) => el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, ...o }));
const hud = () => $$('.dim-hud input');
const typeHud = (vals) => { const ins = hud(); vals.forEach((v, i) => { if (v != null) ins[i].value = String(v); }); ins[0].dispatchEvent(new w.Event('input')); key(ins[0], 'Enter'); };
const cons = () => S().state.constraints ?? [];

// ——— ribbon ———
const tabs = $$('.ribbon-tab').map((t) => t.textContent);
ok(tabs.join(',') === 'Sketch,Solid,Modify,Sheet metal,Assemble,Inspect,Drawing,Export', `ribbon groups in order: ${tabs.join(' · ')}`);
ok($('.ribbon-panel.active')?.dataset.group === 'Sketch', 'Sketch tab open by default');
$('.ribbon-tab[data-group="Modify"]').click();
ok($('.ribbon-panel.active')?.dataset.group === 'Modify' && !!$('.ribbon-panel.active [data-tool="fillet"]'), 'Modify tab shows Fillet');
ok(!!$('.ribbon-panel[data-group="Export"] [data-x="step"]') && !!$('.ribbon-panel[data-group="Assemble"] [data-x="import"]'), 'STEP → Export, Import → Assemble');
ok(!!$('.ribbon-panel[data-group="Solid"] #depth') && !!$('.ribbon-panel[data-group="Drawing"] [data-action="dxf"]'), 'Depth in Solid, DXF in Drawing');
$('.ribbon-tab[data-group="Sketch"]').click();

// ——— tooltip ———
$('[data-tool="arc"]').dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true }));
await tick(700);
const tip = $('.tip');
ok(!tip.classList.contains('hidden') && /3-point/.test(tip.textContent) && tip.querySelector('kbd')?.textContent === 'A', `tooltip: ${tip.textContent}`);
$('[data-tool="arc"]').dispatchEvent(new w.MouseEvent('mouseout', { bubbles: true }));

// ——— command search ———
key(d.body, '/');
const pal = $('.palette');
ok(!pal.classList.contains('hidden') && d.activeElement === $('.palette-input'), '/ opens command search, focused');
$('.palette-input').value = 'fill'; $('.palette-input').dispatchEvent(new w.Event('input'));
ok($('.palette-list li.on')?.dataset.id === 'fillet', `"fill" ranks Fillet first (${$('.palette-list li.on')?.dataset.id})`);
key($('.palette-input'), 'Enter');
ok(pal.classList.contains('hidden') && S().activeTool === 'fillet' && $('[data-tool="fillet"]').classList.contains('active'), 'Enter runs it: Fillet active');
ok(!$('.tool-options').classList.contains('hidden') && !!$('[data-testid="opt-fillet"]'), 'fillet shows its Radius option');
key(d.body, 'k', { ctrlKey: true });
ok(!pal.classList.contains('hidden'), 'Ctrl+K opens command search');
key($('.palette-input'), 'Escape');
ok(pal.classList.contains('hidden'), 'Esc closes it');

// ——— cheat sheet + single-key shortcuts ———
key(d.body, '?');
ok(!$('.cheatsheet').classList.contains('hidden') && /Shift\+C/.test($('.cheatsheet').textContent) && /Coincident/.test($('.cheatsheet').textContent), '? shows the shortcut sheet');
key(d.body, 'Escape');
ok($('.cheatsheet').classList.contains('hidden'), 'Esc closes the sheet');
key(d.body, 'p');
ok(S().activeTool === 'polygon', 'P → Polygon');

// ——— polygon with typed R → radius dimension ———
ptr('pointermove', at(0, 0)); key(canvas, '4');
typeHud([40, 6]);
const pr = cons().find((c) => c.type === 'radius');
ok(S().state.shapes.filter((s) => s.kind === 'line').length === 6 && pr && Math.abs(pr.value - 40) < 1e-9, `polygon R40 → 6 sides + radius dimension (${pr?.value})`);

// ——— slot with typed L and W → length + diameter dimensions ———
key(d.body, 's');
click(at(150, 0));
typeHud([80, 0]);
ok(hud().length === 1, 'slot: after L, asks for width');
typeHud([20]);
const sl = cons().find((c) => c.type === 'length'), sd = cons().find((c) => c.type === 'diameter');
ok(sl && Math.abs(sl.value - 80) < 1e-6 && sd && Math.abs(sd.value - 20) < 1e-9, `slot L80 W20 → length + diameter dimensions (${sl?.value}, ${sd?.value})`);
ok(S().state.shapes.filter((s) => s.kind === 'arc').length === 2, 'slot: two arcs');

// ——— line + constraint commands + colouring status ———
key(d.body, 'Escape'); key(d.body, 'v');
const before = S().state.shapes.length;
S().loadShapes([{ id: 'ln', kind: 'line', a: { x: 0, y: 100 }, b: { x: 90, y: 108 } }]);
ok(S().state.shapes.length === before + 1, 'line added');
S().doc.select('ln'); S().refresh();
key(d.body, 'h');
const ln = S().state.shapes.find((s) => s.id === 'ln');
ok(cons().some((c) => c.type === 'horizontal' && c.l.id === 'ln') && Math.abs(ln.a.y - ln.b.y) < 1e-6, 'select line + H → horizontal constraint, line levels');
ok(/free \(blue\)/.test($('#constraint-state').textContent), `status shows constraint state: ${$('#constraint-state').textContent}`);
key(d.body, 'h');
ok(/Already|fight|redundant/i.test($('#hint').textContent), `repeating H explains itself: ${$('#hint').textContent}`);
key(d.body, 'd');
await tick(5);
const lenDim = cons().find((c) => c.type === 'length' && c.l.id === 'ln');
ok(!!lenDim && !$('.dim-edit').classList.contains('hidden'), 'select line + D → length dimension, inline editor opens');
$('.dim-edit').value = '120'; key($('.dim-edit'), 'Enter');
const ln2 = S().state.shapes.find((s) => s.id === 'ln');
ok(Math.abs(Math.hypot(ln2.b.x - ln2.a.x, ln2.b.y - ln2.a.y) - 120) < 1e-4, 'edit dimension 120 → line is 120 long');

// ——— context menu ———
const mid = at(60, 100);
canvas.dispatchEvent(new w.PointerEvent('pointerdown', { clientX: mid.x, clientY: mid.y, button: 2, bubbles: true }));
canvas.dispatchEvent(new w.PointerEvent('pointerup', { clientX: mid.x, clientY: mid.y, button: 2, bubbles: true }));
const menu = $('.ctx-menu');
const labels = $$('.ctx-menu li').map((li) => li.textContent);
ok(!menu.classList.contains('hidden') && labels.some((l) => l.startsWith('Make construction')) && labels.some((l) => l.startsWith('Horizontal')), `right-click a line → shape menu (${labels.filter(Boolean).slice(0, 4).join(' | ')}…)`);
$$('.ctx-menu li').find((li) => li.dataset.id === 'construction').click();
ok(S().state.shapes.find((s) => s.id === 'ln').construction === true && menu.classList.contains('hidden'), 'menu → Make construction');
const empty = at(-300, -300);
canvas.dispatchEvent(new w.PointerEvent('pointerdown', { clientX: empty.x, clientY: empty.y, button: 2, bubbles: true }));
canvas.dispatchEvent(new w.PointerEvent('pointerup', { clientX: empty.x, clientY: empty.y, button: 2, bubbles: true }));
ok($$('.ctx-menu li').some((li) => li.dataset.id === 'line') && $$('.ctx-menu li').some((li) => li.dataset.id === 'shortcuts'), 'right-click empty canvas → draw / view menu');
key(d, 'Escape');

// ——— modify tool through the canvas: fillet a corner ———
S().loadShapes([{ id: 'f1', kind: 'line', a: { x: 300, y: 0 }, b: { x: 400, y: 0 } }, { id: 'f2', kind: 'line', a: { x: 400, y: 0 }, b: { x: 400, y: 100 } }]);
M.runCommand('fillet');
click(at(400, 0));
ok(S().state.shapes.some((s) => s.kind === 'arc' && Math.abs(s.r - 6) < 1e-6 && Math.abs(s.cx - 394) < 1e-3), 'fillet tool: click corner → R6 arc');

// ——— Gauge r9: lengths drawn in inches are stored rounded to 1e-6 mm (2 in = 50.8, not 50.80000000000001) ———
{
  const us = $('#units'); us.value = 'in'; us.dispatchEvent(new w.Event('change')); await tick(20);
  const r6 = (v) => v === +v.toFixed(6);
  const lens = (sh) => sh.kind === 'line' ? [sh.a.x, sh.a.y, sh.b.x, sh.b.y] : sh.kind === 'rect' ? [sh.x, sh.y, sh.w, sh.h] : [sh.cx, sh.cy, sh.r];
  S().loadShapes([]); await tick(5);
  const rects = [];
  for (const [x0, y0, mode] of [[100, 50, 'click'], [300, 50, 'drag'], [-12.345, 66.6, 'click'], [190, 65, 'drag'], [3.3333, 7.77, 'click']]) {
    S().setTool('rect'); await tick(5);
    if (mode === 'click') { click(at(x0, y0)); ptr('pointermove', at(x0 + 60, y0 + 30)); }
    else { ptr('pointermove', at(x0, y0)); ptr('pointerdown', at(x0, y0)); ptr('pointermove', at(x0 + 60, y0 + 30)); }
    typeHud(['2', '1']); await tick(20);
    rects.push(S().state.shapes.at(-1));
  }
  ok(rects.length === 5 && rects.every((r) => r.kind === 'rect' && r.w === 50.8 && r.h === 25.4 && r6(r.x) && r6(r.y)), `inches: 2 × 1 in rectangles store exactly ${rects.map((r) => `${r.w} × ${r.h}`).join(', ')} (Gauge: 50.80000000000001 × 25.400000000000006)`);
  S().setTool('line'); await tick(5); click(at(101.6, 203.2)); ptr('pointermove', at(160, 240)); typeHud(['3', '33']); await tick(20);
  const ln = S().state.shapes.at(-1);
  key(d.body, 'Escape'); await tick(5);
  ok(!!ln && lens(ln).every(r6) && Math.abs(Math.hypot(ln.b.x - ln.a.x, ln.b.y - ln.a.y) - 76.2) < 1e-5, `inches: a 3 in line at 33° stores 1e-6-rounded ends (${ln && JSON.stringify([ln.a, ln.b])})`);
  S().setTool('circle'); await tick(5); click(at(12.7, 333.3)); ptr('pointermove', at(30, 340)); typeHud(['1.5']); await tick(20);
  const ci = S().state.shapes.at(-1);
  ok(!!ci && ci.r === 19.05 && lens(ci).every(r6), `inches: a 1.5 in circle stores r ${ci?.r} (centre ${ci?.cx}, ${ci?.cy})`);
  S().setTool('select'); await tick(5);
  S().doc.select(rects[0].id); await tick(5);
  const n0 = S().state.shapes.length, perr = S().pattern({ kind: 'rect', nx: 4, ny: 2, dx: 50.8 * 1.5, dy: 25.4 * 1.5 }); await tick(20);
  const pat = S().state.shapes.slice(n0);
  ok(!perr && pat.length === 7 && pat.every((p) => lens(p).every(r6)) && pat.some((p) => p.x === 100 + 3 * 76.2 - 0 && p.w === 50.8), `inches: a 3 in × 1.5 in pattern stores 1e-6-rounded copies (${pat.map((p) => p.x).join(', ')})${perr ? ` [${perr}]` : ''}`);
  const all = S().state.shapes.flatMap(lens);
  ok(all.length > 20 && all.every(r6), `every stored sketch length is on the 1e-6 mm grid (${all.filter((v) => !r6(v)).slice(0, 4).join(', ') || 'all'})`);
  us.value = 'mm'; us.dispatchEvent(new w.Event('change')); await tick(20);
}

// ——— project v3 save ———
downloads.length = 0;
$('[data-x="save"]').click();
const saved = JSON.parse(await downloads.at(-1).text());
ok(saved.version === 8 && saved.constraints.length === cons().length && saved.constraints.some((c) => c.type === 'diameter'), `Save writes project v8 with ${saved.constraints.length} constraints/dimensions`);

console.log(`\nUI sketch: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
process.exit(0);
