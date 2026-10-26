/**
 * UI smoke test: bundles src/main.ts (3D view stubbed — no WebGL in jsdom) and drives the real DOM:
 * typed dimensions, properties panel, constraints, units, undo/redo, recliner controls and both downloads.
 */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bundle = await esbuild.build({
  entryPoints: [resolve(repo, 'src/main.ts')], bundle: true, format: 'iife', write: false,
  loader: { '.css': 'empty' }, logLevel: 'error', external: ['node:*'],
  plugins: [{ name: 'stub-3d', setup(b) {
    b.onResolve({ filter: /\/extrudeView$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubExtrudeView.ts') }));
    b.onResolve({ filter: /\/manifoldLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubManifoldLoader.ts') }));
    b.onResolve({ filter: /\/solverLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubSolverLoader.ts') }));
  } }],
});
const manifoldWasm = readFileSync(resolve(repo, 'node_modules/manifold-3d/manifold.wasm'));
const AUTOSAVE = 'maker-cad.autosave.v1';
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
function boot(preset) {
  const dom = new JSDOM('<!doctype html><div id="app"></div>', { pretendToBeVisual: true, runScripts: 'outside-only', url: 'http://localhost/' });
  const w = dom.window;
  if (preset) w.localStorage.setItem(AUTOSAVE, preset);
  w.__manifoldWasm = manifoldWasm;
  return w;
}
const w = boot();
const noop = new Proxy(function () {}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 40 }) : noop), apply: () => noop, set: () => true });
w.HTMLCanvasElement.prototype.getContext = () => noop;
w.HTMLElement.prototype.getBoundingClientRect = function () { return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0 }; };
Object.defineProperty(w.HTMLElement.prototype, 'clientWidth', { get: () => 800 });
Object.defineProperty(w.HTMLElement.prototype, 'clientHeight', { get: () => 600 });
w.ResizeObserver = class { constructor(cb) { this.cb = cb; } observe() { this.cb([]); } };
w.HTMLCanvasElement.prototype.setPointerCapture = () => {}; w.HTMLCanvasElement.prototype.releasePointerCapture = () => {}; w.HTMLCanvasElement.prototype.hasPointerCapture = () => false;
w.PointerEvent = class extends w.MouseEvent { constructor(t, o = {}) { super(t, o); this.pointerId = 1; } };
const downloads = [];
w.URL.createObjectURL = (b) => { downloads.push(b); return 'blob:x'; }; w.URL.revokeObjectURL = () => {};
w.HTMLAnchorElement.prototype.click = function () { downloads.at(-1).name = this.download; };
w.structuredClone = structuredClone; w.TextEncoder = TextEncoder; w.Blob = Blob;
const downloadsFor = (win) => {
  const list = [];
  win.URL.createObjectURL = (b) => { list.push(b); return 'blob:x'; }; win.URL.revokeObjectURL = () => {};
  win.HTMLAnchorElement.prototype.click = function () { list.at(-1).name = this.download; };
  return list;
};
w.eval(bundle.outputFiles[0].text);
// The CSG engine (manifold WASM) loads asynchronously; the app re-renders with bodies (≠ null) once it's ready.
const csgUp = async (win) => { for (let i = 0; i < 500 && win.__view.bodies === null; i++) await tick(10); return win.__view.bodies !== null; };
const csgLoaded = await csgUp(w);
const d = w.document, $ = (s) => d.querySelector(s);
const canvas = $('.sketch-canvas');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const ptr = (type, sx, sy, button = 0) => canvas.dispatchEvent(new w.PointerEvent(type, { clientX: sx, clientY: sy, button, bubbles: true }));
const key = (el, k) => el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true }));
const view = w.__view;
ok(csgLoaded, 'CSG engine (manifold-3d WASM) loads and the view gets evaluated bodies');
ok(view.chair.length > 50 && view.visible, `recliner posed on load (${view.chair.length} parts)`);
// Rectangle: click a corner, type 300 Tab 200 Enter.
$('[data-tool="rect"]').click();
ptr('pointermove', 200, 300); ptr('pointerdown', 200, 300); ptr('pointerup', 200, 300);
ok(!$('.dim-hud').classList.contains('hidden'), 'HUD opens after first click');
key(canvas, '3');
const hudIn = [...d.querySelectorAll('.dim-hud input')];
ok(d.activeElement === hudIn[0] && hudIn[0].value === '3', 'typing a digit focuses W field');
hudIn[0].value = '300'; hudIn[1].value = '200'; hudIn[1].dispatchEvent(new w.Event('input'));
key(hudIn[1], 'Enter');
const app = () => w.__view; // state comes via solids; read shapes from the status
ok($('#shape-count').textContent === '1', 'rect committed');
ok($('#size-readout').textContent.includes('W 300') && $('#size-readout').textContent.includes('H 200'), `rect is 300×200: ${$('#size-readout').textContent}`);
// Properties panel edit: width 250, then undo.
const wIn = d.querySelector('.props input[data-field="w"]');
ok(!!wIn && wIn.value === '300', 'props shows width 300');
wIn.value = '250'; key(wIn, 'Enter');
ok($('#size-readout').textContent.includes('W 250'), 'props edit width → 250');
// Extrude with typed depth 3/4in.
$('#depth').value = '3/4in';
$('[data-action="extrude"]').click();
ok(view.solids.length === 1 && Math.abs(view.solids[0].depth - 19.05) < 1e-9 && view.solids[0].width === 250, `extruded 19.05 deep, 250 wide`);
const depthIn = d.querySelector('.props input[data-field="depth"]');
ok(!!depthIn, 'props shows Extrude depth field');
depthIn.value = '25'; key(depthIn, 'Enter');
ok(view.solids[0].depth === 25, 'depth edit → 25');
$('[data-action="undo"]').click();
ok(Math.abs(view.solids[0].depth - 19.05) < 1e-9, 'undo depth');
$('[data-action="undo"]').click(); $('[data-action="undo"]').click();
ok($('#size-readout').textContent.includes('W 300') && view.solids.length === 0, 'undo extrude + width edit');
$('[data-action="redo"]').click();
ok($('#size-readout').textContent.includes('W 250'), 'redo width edit');
// Line: click start, type length 100 / angle 30, Enter; chain continues; Esc.
$('[data-tool="line"]').click();
ptr('pointermove', 400, 300); ptr('pointerdown', 400, 300); ptr('pointerup', 400, 300);
key(canvas, '1');
let li = [...d.querySelectorAll('.dim-hud input')];
li[0].value = '100'; li[1].value = '30'; key(li[1], 'Enter');
ok($('#shape-count').textContent === '2', 'line committed');
ok(!$('.dim-hud').classList.contains('hidden'), 'line chains (HUD reopened at end point)');
key(canvas, 'Escape');
ok($('.dim-hud').classList.contains('hidden'), 'Esc ends chain');
ok(/Length 100\b/.test($('#size-readout').textContent), `line length 100: ${$('#size-readout').textContent}`);
const angIn = d.querySelector('.props input[data-field="ang"]');
ok(angIn && Math.abs(Number(angIn.value) - 30) < 1e-6, 'line angle 30 in props');
// H constraint.
[...d.querySelectorAll('.props button')].find((b) => b.textContent === 'H').click();
ok(Number(d.querySelector('.props input[data-field="ang"]').value) === 0 && d.querySelector('.props input[data-field="y2"]').disabled, 'H constraint makes line horizontal, locks Y2');
// Circle: click centre, type Ø 50.
$('[data-tool="circle"]').click();
ptr('pointermove', 100, 100); ptr('pointerdown', 100, 100); ptr('pointerup', 100, 100);
key(canvas, '5');
const ci = [...d.querySelectorAll('.dim-hud input')]; ci[0].value = '50'; key(ci[0], 'Enter');
ok($('#size-readout').textContent.startsWith('Ø 50'), `circle Ø50: ${$('#size-readout').textContent}`);
// Drag-draw circle without typing.
ptr('pointermove', 600, 450); ptr('pointerdown', 600, 450); ptr('pointermove', 640, 450); ptr('pointerup', 640, 450);
ok($('#shape-count').textContent === '4', 'drag-drawn circle');
// Inch units.
$('#units').value = 'in'; $('#units').dispatchEvent(new w.Event('change'));
const inchDia = d.querySelector('.props input[data-field="dia"]').value; ok(Math.abs(Number(inchDia) - 40 / 25.4) < 0.001 || Math.abs(Number(inchDia) * 25.4 - Number($('#size-readout').textContent.match(/Ø ([\d.]+)/)[1])) < 0.05, `inch display: Ø ${inchDia} in (${$('#size-readout').textContent})`);
$('#units').value = 'mm'; $('#units').dispatchEvent(new w.Event('change'));
// Recliner controls.
ok(!d.querySelector('[data-notch]') && !d.querySelector('#foot'), 'no separate back/footrest controls — one lever');
const lever = $('#lever');
w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
ok(/^10%$/.test($('#lever-value').textContent), `→ pulls the lever 10% (${$('#lever-value').textContent}; ${$('#lever-readout').textContent})`);
w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
ok($('#lever-value').textContent === 'upright', '← pushes it back upright');
lever.value = lever.max; lever.dispatchEvent(new w.Event('input'));
ok($('#lever-value').textContent === 'full' && /footrest level/.test($('#lever-readout').textContent), `lever full: ${$('#lever-readout').textContent}`);
// Exports.
$('[data-action="stl"]').click();
const stl = downloads.at(-1);
ok(stl?.name === 'maker-cad-scene.stl' && stl.size > 84, `STL download ${stl?.size} bytes`);
const buf = new DataView(await stl.arrayBuffer());
ok(84 + 50 * buf.getUint32(80, true) === stl.size, `STL header count ${buf.getUint32(80, true)} matches size`);
ok(Buffer.from(await stl.arrayBuffer()).equals(readFileSync(resolve(repo, 'media/recliner.stl'))), 'in-app STL (lever full, no solids) is byte-identical to media/recliner.stl');
$('[data-action="dxf"]').click();
const dxf = downloads.at(-1); const txt = await dxf.text();
ok(dxf.name === 'maker-cad-sketch.dxf' && (txt.match(/\nCIRCLE\n/g) || []).length === 2 && (txt.match(/\nPOLYLINE\n/g) || []).length === 1 && (txt.match(/\nLINE\n/g) || []).length === 1, 'DXF download with 1 POLYLINE, 2 CIRCLE, 1 LINE');
$('#show-chair').checked = false; $('#show-chair').dispatchEvent(new w.Event('change'));
const nDl = downloads.length;
$('[data-action="stl"]').click();
ok(downloads.length === nDl && /Nothing to export/.test($('#hint').textContent), 'no solids + recliner hidden → no STL, explains why');
$('[data-tool="select"]').click();
ptr('pointerdown', 600, 450); ptr('pointerup', 600, 450);
$('#depth').value = '12'; $('[data-action="extrude"]').click();
$('[data-action="stl"]').click();
const stl2 = downloads.at(-1);
// manifold extrude of a 48-gon: 2 × 46 cap triangles + 96 wall triangles.
ok(stl2.name === 'maker-cad-scene.stl' && (stl2.size - 84) / 50 === 2 * 46 + 2 * 48, `solids-only STL: ${(stl2.size - 84) / 50} triangles (cylinder, 48 segments, CSG mesh)`);
ok(view.bodies?.length === 1, '3D view gets the evaluated body');
// Operation + material controls.
const opSel = $('#extrude-op');
ok(opSel && [...opSel.options].map((o) => o.value).join() === 'new,cut', 'Extrude operation: New body / Cut');
const matSel = d.querySelector('.props select[data-field="material"]');
ok(!!matSel, 'props shows a Material select for an extruded solid');
matSel.value = 'steel-A36'; matSel.dispatchEvent(new w.Event('change'));
ok(view.solids[0].material === 'steel-A36', 'material set on the solid');
// STEP export.
$('[data-x="step"]').click();
const stepDl = downloads.at(-1); const stepTxt = await stepDl.text();
ok(stepDl.name === 'maker-cad-scene.step' && stepTxt.startsWith('ISO-10303-21;') && (stepTxt.match(/MANIFOLD_SOLID_BREP\(/g) || []).length === 1 && /AUTOMOTIVE_DESIGN/.test(stepTxt), 'Export STEP: AP214 file with 1 MANIFOLD_SOLID_BREP');
// Fabrication export (solids only).
$('[data-x="fab"]').click();
const fabDl = downloads.at(-1);
const fabZip = unzipSync(new Uint8Array(await fabDl.arrayBuffer()));
const fabNames = Object.keys(fabZip);
ok(fabDl.name.endsWith('-fab.zip') && fabNames.some((n) => n.endsWith('/manifest.csv')) && fabNames.some((n) => n.endsWith('/README.txt')), `Fabrication zip: ${fabNames.length} files incl. manifest + README`);
const fabDxf = fabNames.filter((n) => n.endsWith('.dxf'));
ok(fabDxf.length === 1 && /\/metal\/disc-d40_steel-A36_12\.0mm_qty1\.dxf$/.test(fabDxf[0]) && /\nCIRCLE\n/.test(strFromU8(fabZip[fabDxf[0]])) && /\nCUT\n/.test(strFromU8(fabZip[fabDxf[0]])), `Fabrication DXF for the steel disc: ${fabDxf[0]}`);
// Save → New → Undo → Open.
$('[data-x="save"]').click();
const saveDl = downloads.at(-1); const saved = await saveDl.text(); const savedJson = JSON.parse(saved);
ok(saveDl.name === 'project.makercad.json' && savedJson.format === 'maker-cad-project' && savedJson.version === 8 && savedJson.shapes.length === 4 && savedJson.solids[0].material === 'steel-A36' && savedJson.recliner.visible === false, 'Save downloads a versioned project with shapes, solids, material, recliner state');
$('[data-x="new"]').click();
ok($('#shape-count').textContent === '0' && view.solids.length === 0, 'New clears the document');
$('[data-action="undo"]').click();
ok($('#shape-count').textContent === '4' && view.solids.length === 1, 'Undo after New restores it');
const proj = JSON.parse(saved);
proj.shapes.push({ id: 'pb', kind: 'rect', x: 1000, y: 0, w: 300, h: 200 }, { id: 'ph1', kind: 'circle', cx: 1020, cy: 20, r: 4 }, { id: 'ph2', kind: 'circle', cx: 1150, cy: 100, r: 15 }, { id: 'pk', kind: 'rect', x: 1200, y: 60, w: 60, h: 40 });
proj.solids.push({ id: 'pb-s', sourceShapeId: 'pb', kind: 'box', width: 300, height: 200, depth: 19, cx: 1150, cy: 100 }, { id: 'pk-s', sourceShapeId: 'pk', kind: 'box', width: 60, height: 40, depth: 6, cx: 1230, cy: 80, op: 'cut' });
proj.units = 'in'; proj.recliner = { visible: true, leverDeg: 20 };
const fileIn = $('#project-file');
Object.defineProperty(fileIn, 'files', { configurable: true, value: [{ name: 'board.makercad.json', text: async () => JSON.stringify(proj) }] });
fileIn.dispatchEvent(new w.Event('change'));
await tick(5);
ok($('#shape-count').textContent === '8' && $('#solid-count').textContent === '3' && $('#units').value === 'in' && $('#show-chair').checked && Math.abs(Number($('#lever').value) - 20) < 1e-9, `Open loads shapes, solids, units, recliner + lever (${$('#hint').textContent})`);
const board = view.bodies.find((b) => b.id === 'pb-s');
ok(board && board.holeShapeIds.length === 2 && board.cutIds.join() === 'pk-s' && board.blindCutIds.length === 1, 'opened board has 2 through-holes and a 6 mm pocket');
$('#show-chair').checked = false; $('#show-chair').dispatchEvent(new w.Event('change'));
$('[data-action="stl"]').click();
const stl3 = downloads.at(-1);
ok((stl3.size - 84) / 50 > 2 * 46 + 2 * 48 + 12 + 4 * 48, `STL with holes + pocket: ${(stl3.size - 84) / 50} triangles`);
$('[data-action="undo"]').click();
ok($('#shape-count').textContent === '4', 'Undo after Open goes back to the previous document');
$('[data-action="redo"]').click();
const nDl2 = downloads.length;
fileIn.dispatchEvent(new w.Event('change'));
Object.defineProperty(fileIn, 'files', { configurable: true, value: [{ name: 'junk.json', text: async () => '{"format":"nope"}' }] });
fileIn.dispatchEvent(new w.Event('change'));
await tick(5);
ok(/Couldn't open project/.test($('#hint').textContent) && $('#shape-count').textContent === '8' && downloads.length === nDl2, 'a bad file is refused and leaves the document alone');
// Autosave (debounced 400 ms) → restore in a fresh page.
await tick(500);
const auto = w.localStorage.getItem(AUTOSAVE);
ok(auto && JSON.parse(auto).shapes.length === 8 && JSON.parse(auto).units === 'in', 'autosave written to localStorage');
{
  const w2 = boot(auto);
  const dl2 = downloadsFor(w2);
  w2.HTMLCanvasElement.prototype.getContext = () => noop;
  w2.HTMLElement.prototype.getBoundingClientRect = w.HTMLElement.prototype.getBoundingClientRect;
  Object.defineProperty(w2.HTMLElement.prototype, 'clientWidth', { get: () => 800 });
  Object.defineProperty(w2.HTMLElement.prototype, 'clientHeight', { get: () => 600 });
  w2.ResizeObserver = w.ResizeObserver; w2.structuredClone = structuredClone; w2.TextEncoder = TextEncoder; w2.Blob = Blob;
  w2.eval(bundle.outputFiles[0].text);
  await csgUp(w2);
  const $2 = (s) => w2.document.querySelector(s);
  ok($2('#shape-count').textContent === '8' && $2('#solid-count').textContent === '3' && $2('#units').value === 'in' && /Restored autosave/.test($2('#hint').textContent), `reload restores the autosave (${$2('#hint').textContent})`);
  ok(w2.__view.bodies?.length === 2, 'restored bodies evaluated');
  $2('[data-action="undo"]').click();
  ok($2('#shape-count').textContent === '8', 'restore is not an undo step');
  void dl2;
}
ok(w.sessionStorage.getItem(AUTOSAVE) === auto, 'autosave also kept per tab (sessionStorage)');
{
  // another tab wrote the shared copy since: a reload of THIS tab restores its own document, not the other tab's
  const other = JSON.parse(auto); other.shapes = other.shapes.slice(0, 2); other.solids = [];
  const w3 = boot(JSON.stringify(other));
  w3.sessionStorage.setItem(AUTOSAVE, auto);
  w3.HTMLCanvasElement.prototype.getContext = () => noop;
  w3.HTMLElement.prototype.getBoundingClientRect = w.HTMLElement.prototype.getBoundingClientRect;
  Object.defineProperty(w3.HTMLElement.prototype, 'clientWidth', { get: () => 800 });
  Object.defineProperty(w3.HTMLElement.prototype, 'clientHeight', { get: () => 600 });
  w3.ResizeObserver = w.ResizeObserver; w3.structuredClone = structuredClone; w3.TextEncoder = TextEncoder; w3.Blob = Blob;
  w3.eval(bundle.outputFiles[0].text);
  await csgUp(w3);
  const $3 = (q) => w3.document.querySelector(q);
  ok($3('#shape-count').textContent === '8' && /this tab/.test($3('#hint').textContent), `reload keeps this tab's document when another tab saved since (${$3('#shape-count').textContent} shapes; ${$3('#hint').textContent})`);
}
$('#units').value = 'mm'; $('#units').dispatchEvent(new w.Event('change'));
$('[data-action="sample"]').click();
ok($('#shape-count').textContent === '17', 'sample sketch adds 9 shapes');
console.log(fails ? `${fails} FAILED` : 'UI smoke: all passed');
process.exit(fails ? 1 : 0);
