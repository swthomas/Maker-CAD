/**
 * UI test for importing pieces: boots the real app in jsdom with ?import=<url> served by a local test server (the saved
 * TCF sample), then drives the piece panel, group tree, part properties (undo), exports, the Import button (bad file →
 * errors), the unsaved-changes confirm, drag-and-drop, postMessage (origin allowlist) and the proxy fallback.
 */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE = readFileSync(resolve(repo, 'docs/samples/qa-sofa-v1.json'), 'utf8');
const TABLE = readFileSync(resolve(repo, 'docs/examples/small-table.json'), 'utf8');
const CHAIR = readFileSync(resolve(repo, 'docs/examples/dining-chair.json'), 'utf8');

const bundle = await esbuild.build({
  entryPoints: [resolve(repo, 'src/main.ts')], bundle: true, format: 'iife', write: false,
  loader: { '.css': 'empty' }, logLevel: 'error', external: ['node:*'],
  plugins: [{ name: 'stub-3d', setup(b) {
    b.onResolve({ filter: /\/extrudeView$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubExtrudeView.ts') }));
    b.onResolve({ filter: /\/manifoldLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubManifoldLoader.ts') }));
    b.onResolve({ filter: /\/solverLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubSolverLoader.ts') }));
  } }],
});
const { handleImportProxy } = await import(resolve(repo, 'scripts/lib/importProxy.ts')).catch(async () => {
  // .ts import needs tsx; bundle it on the fly.
  const r = await esbuild.build({ entryPoints: [resolve(repo, 'scripts/lib/importProxy.ts')], bundle: true, format: 'esm', platform: 'node', write: false });
  return import(`data:text/javascript;base64,${Buffer.from(r.outputFiles[0].text).toString('base64')}`);
});

// Test server: /cad/sample.json with CORS *, /nocors/sample.json without (the app must fall back to the proxy).
let hits = 0;
const server = createServer((req, res) => {
  hits++;
  if (req.url === '/cad/sample.json') { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Content-Type', 'application/json'); return res.end(SAMPLE); }
  if (req.url === '/nocors/sample.json') { res.setHeader('Content-Type', 'application/json'); return res.end(SAMPLE); }
  res.statusCode = 404; res.end('{}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const proxy = createServer((req, res) => void handleImportProxy(req, res));
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
const pport = proxy.address().port;

const manifoldWasm = readFileSync(resolve(repo, 'node_modules/manifold-3d/manifold.wasm'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const noop = new Proxy(function () {}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 40 }) : noop), apply: () => noop, set: () => true });
let fetchLog = [];
function boot(url) {
  const dom = new JSDOM('<!doctype html><div id="app"></div>', { pretendToBeVisual: true, runScripts: 'outside-only', url });
  const w = dom.window;
  w.__manifoldWasm = manifoldWasm;
  w.HTMLCanvasElement.prototype.getContext = () => noop;
  w.HTMLElement.prototype.getBoundingClientRect = function () { return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0 }; };
  Object.defineProperty(w.HTMLElement.prototype, 'clientWidth', { get: () => 800 });
  Object.defineProperty(w.HTMLElement.prototype, 'clientHeight', { get: () => 600 });
  w.ResizeObserver = class { constructor(cb) { this.cb = cb; } observe() { this.cb([]); } };
  w.HTMLCanvasElement.prototype.setPointerCapture = () => {}; w.HTMLCanvasElement.prototype.releasePointerCapture = () => {};
  w.PointerEvent = class extends w.MouseEvent { constructor(t, o = {}) { super(t, o); this.pointerId = 1; } };
  w.structuredClone = structuredClone; w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder; w.Blob = Blob;
  w.downloads = [];
  w.URL.createObjectURL = (b) => { w.downloads.push(b); return 'blob:x'; }; w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () { w.downloads.at(-1).name = this.download; };
  // Browser-like fetch: cross-origin needs Access-Control-Allow-Origin; relative /__import goes to the dev-server proxy.
  w.fetch = async (u, init) => {
    fetchLog.push(String(u));
    if (String(u).startsWith('/__import')) return fetch(`http://127.0.0.1:${pport}${u}`);
    const r = await fetch(u, init);
    if (new URL(u).origin !== new URL(url).origin && r.headers.get('access-control-allow-origin') !== '*') throw new TypeError('Failed to fetch (CORS)');
    return r;
  };
  w.confirmAnswers = [];
  w.confirm = (msg) => { w.lastConfirm = msg; return w.confirmAnswers.length ? w.confirmAnswers.shift() : true; };
  w.eval(bundle.outputFiles[0].text);
  return w;
}
const csgUp = async (win) => { for (let i = 0; i < 500 && win.__view.bodies === null; i++) await tick(10); return win.__view.bodies !== null; };
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

// ——— ?import= with CORS ———
const importUrl = `http://127.0.0.1:${port}/cad/sample.json`;
const w = boot(`http://127.0.0.1:5173/?import=${encodeURIComponent(importUrl)}`);
await csgUp(w);
await w.__makerImport.ready;
// the 3D build runs as its own task after the import (main.ts yields): wait for it
for (let i = 0; i < 100 && w.__view.parts.length !== 19; i++) await tick(10);
const d = w.document, $ = (s) => d.querySelector(s), $$ = (s) => [...d.querySelectorAll(s)];
const view = w.__view;
ok(view.parts.length === 19, `?import= loads the TCF sample: ${view.parts.length} parts (${$('#hint').textContent})`);
ok(fetchLog[0] === importUrl && !fetchLog.some((u) => u.startsWith('/__import')), 'direct CORS fetch used (no proxy)');
ok(!view.visible && view.framed >= 1, 'recliner hidden and camera framed on the piece');
ok(!new URL(w.location.href).searchParams.has('import'), '?import= removed from the address bar after loading');
ok(/converted from tcf-cad-neutral-0\.1/.test($('#hint').textContent), 'hint says the adapter converted it');
await new Promise((r) => setTimeout(r, 4300)); // past the transient-hint timeout
ok(!/Importing/.test($('#hint').textContent) && /Imported/.test($('#hint').textContent), `status line keeps the result, not "Importing …" (${$('#hint').textContent})`);
const panel = $('.piece-panel');
ok(panel && !panel.classList.contains('hidden') && /Mountain Curved Hickory Chair/.test($('.pp-title').textContent), `piece panel shows the title: ${$('.pp-title')?.textContent}`);
ok(/piece: chair/.test($('.pp-brief')?.textContent ?? '') && !$('.pp-images img')?.getAttribute('src') && ($('.pp-images-show')?.click(), true) && $('.pp-images img')?.getAttribute('src') === `http://127.0.0.1:${port}/uploads/studio/lineup/live-c-diningchair-steambent-walnut-1.jpg`, 'brief text and the render image (loaded on demand; URL resolved against the import file)');
{ const im = $('.pp-images img'); im?.dispatchEvent(new w.Event('error')); const ph = $('[data-testid="image-unavailable"]'); ok(!!ph && /image unavailable offline/.test(ph.textContent) && !$('.pp-images img'), `an unreachable image becomes a placeholder (${ph?.textContent})`); }
ok($$('.pp-meta .badge-estimated').length === 1, 'estimated badge');
const groups = $$('.pp-tree details').map((x) => `${x.dataset.group}:${x.querySelectorAll('.pp-part').length}`);
ok(groups.join() === 'Legs:4,Frame:6,Seat:2,Back:7', `group tree: ${groups.join(', ')}`);
// Collapse a group (state survives re-render).
const legsDet = $('.pp-tree details[data-group="Legs"]'); legsDet.open = false; legsDet.dispatchEvent(new w.Event('toggle'));
// Select a group.
$('.pp-tree [data-group-select="Frame"]').click();
ok(view.partSel.length === 6 && /Group Frame · 6 parts/.test($('.props-title').textContent), `select by group: ${view.partSel.length} parts · ${$('.props-title').textContent}`);
ok($('.pp-tree details[data-group="Legs"]').open === false, 'collapsed group stays collapsed after re-render');
const moveY = $('.props input[data-field="move.y"]'); moveY.value = '10'; moveY.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
ok(view.parts.filter((p) => p.group === 'Frame').every((p) => p.transform.position.y === 272 || p.transform.position.y === 178), 'group move +10 in Y (one step)');
$('[data-action="undo"]').click();
ok(view.parts.find((p) => p.id === 'frame-front').transform.position.y === 262, 'undo group move');
// Select a single part from the tree.
$('.pp-tree [data-part="leg-fl"]').click();
ok(view.partSel.join() === 'leg-fl' && /Front left leg · cylinder · Legs/.test($('.props-title').textContent), `select part: ${$('.props-title').textContent}`);
ok($('.props input[data-field="dimensions.diameter"]').value === '57' && $('.props input[data-field="dimensions.length"]').value === '300', 'props: Ø 57, length 300');
ok(/estimated/.test($('.props-badges').textContent), 'props: estimated badge');
const posY = $('.props input[data-field="transform.position.y"]'); posY.value = '160'; posY.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
ok(view.parts.find((p) => p.id === 'leg-fl').transform.position.y === 160, 'edit position Y → 160');
const rotZ = $('.props input[data-field="transform.rotation.z"]'); rotZ.value = '12.5'; rotZ.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
ok(view.parts.find((p) => p.id === 'leg-fl').transform.rotation.z === 12.5, 'edit rotation Z → 12.5°');
const dia = $('.props input[data-field="dimensions.diameter"]'); dia.value = '2in'; dia.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
ok(Math.abs(view.parts.find((p) => p.id === 'leg-fl').dimensions.diameter - 50.8) < 1e-9, 'edit Ø with units (2in → 50.8)');
const mat = $('.props select[data-field="materialId"]'); mat.value = 'full_grain_semi'; mat.dispatchEvent(new w.Event('change'));
ok(view.parts.find((p) => p.id === 'leg-fl').materialId === 'full_grain_semi', 'change material');
for (let i = 0; i < 4; i++) $('[data-action="undo"]').click();
const leg = view.parts.find((p) => p.id === 'leg-fl');
ok(leg.transform.position.y === 150 && leg.transform.rotation.z === 0 && leg.dimensions.diameter === 57 && leg.materialId === 'hickory', 'four undos restore the part');
// 3D pick.
view.partPick('seat-board', false);
ok(view.partSel.join() === 'seat-board' && /Seat · box/.test($('.props-title').textContent), 'clicking a part in the 3D view selects it');
view.partPick('back-slat', true);
ok(view.partSel.length === 2, 'shift-click adds to the selection');
// Exports include the parts.
$('[data-action="stl"]').click();
const stl = w.downloads.at(-1);
ok(stl.name === 'maker-cad-scene.stl' && (stl.size - 84) / 50 > 19 * 12 && /19 part/.test($('#hint').textContent), `STL includes the parts: ${(stl.size - 84) / 50} triangles`);
$('[data-x="step"]').click();
const step = await w.downloads.at(-1).text();
ok((step.match(/MANIFOLD_SOLID_BREP\(/g) || []).length === 19, 'STEP: 19 solids');
$('[data-x="fab"]').click();
const zip = unzipSync(new Uint8Array(await w.downloads.at(-1).arrayBuffer()));
const names = Object.keys(zip);
ok(names.some((n) => /\/wood\/leg_hickory_qty4\.(step|stl)$/.test(n)) && names.some((n) => /\/wood\/seat_hickory_44\.0mm_qty1\.dxf$/.test(n)) && names.some((n) => /\/upholstery\//.test(n)), `fabrication zip: ${names.length} files incl. wood/leg ×4 and the seat DXF`);
ok(/ESTIMATED/.test(strFromU8(zip[names.find((n) => n.endsWith('README.txt'))])), 'fab README flags estimated dimensions');
// Save → project v2.
$('[data-x="save"]').click();
const saved = JSON.parse(await w.downloads.at(-1).text());
ok(saved.version === 8 && saved.parts.length === 19 && saved.piece.meta.source.app === 'tcf-site', 'Save writes project v8 with parts + piece');
// Import button: bad file → errors in the panel, document untouched.
const fileIn = $('#import-file');
Object.defineProperty(fileIn, 'files', { configurable: true, value: [{ name: 'broken.json', text: async () => JSON.stringify({ format: 'maker-cad.import', formatVersion: '1.0', units: 'mm', piece: { id: 'x', title: 'X' }, parts: [{ id: 'a', name: 'A', kind: 'box', dimensions: { width: -1, height: 2, depth: 3 }, transform: { position: { x: 0, y: 0, z: 0 } } }] }) }] });
$('[data-x="import"]').click();
fileIn.dispatchEvent(new w.Event('change'));
await tick(5);
ok($('[data-testid="import-errors"]') && /parts\[0\]\(a\)\.dimensions\.width: must be greater than 0/.test($('[data-testid="import-errors"]').textContent) && view.parts.length === 19, `bad file: errors shown in the panel (${$('[data-testid="import-errors"] li')?.textContent}), document unchanged`);
ok(/Import failed/.test($('#hint').textContent), 'hint reports the failure');
// Unsaved changes → confirm. Saved just now, so first edit something.
$('.pp-tree [data-part="seat-board"]').click();
const sx = $('.props input[data-field="transform.position.x"]'); sx.value = '5'; sx.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
w.confirmAnswers.push(false);
Object.defineProperty(fileIn, 'files', { configurable: true, value: [{ name: 'small-table.json', text: async () => TABLE }] });
fileIn.dispatchEvent(new w.Event('change'));
await tick(5);
ok(/Replace the current document/.test(w.lastConfirm ?? '') && view.parts.length === 19 && /cancelled/.test($('#hint').textContent), 'unsaved changes → confirm; “Cancel” keeps the document');
w.confirmAnswers.push(true);
fileIn.dispatchEvent(new w.Event('change'));
await tick(5);
ok(view.parts.length === 11 && /White oak side table/.test($('.pp-title').textContent), 'confirm “OK” imports the table (11 parts)');
$('[data-action="undo"]').click();
ok(view.parts.length === 19 && view.parts.find((p) => p.id === 'seat-board').transform.position.x === 5, 'import is one undo step (undo brings back the edited chair)');
$('[data-action="redo"]').click();
// Parameters drive bound parts.
const th = $('.pp-params input[data-param="tableHeight"]');
ok(th && th.value === '720' && $('.pp-params input[data-param="legHeight"]').disabled, 'parameters listed; computed ones read-only');
th.value = '750'; th.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
const top = view.parts.find((p) => p.id === 'top'), lf = view.parts.find((p) => p.id === 'leg-fl');
ok(top.transform.position.y === 737.5 && lf.dimensions.height === 725 && Math.abs(lf.transform.position.y + lf.dimensions.height / 2 - (top.transform.position.y - top.dimensions.height / 2)) < 1e-9, 'tableHeight 750 → legs 725, top still sits on the legs');
$('.pp-tree [data-part="top"]').click();
ok(/ƒ/.test($('.props input[data-field="transform.position.y"]').parentElement.textContent) && $$('.props dd[data-attr="edges"]').length === 2, 'props mark parameter-driven fields (ƒ) and list edge profiles as attributes');
// Drag and drop a .json.
const drop = new w.Event('drop', { bubbles: true, cancelable: true });
Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files: [{ name: 'dining-chair.json', type: 'application/json', text: async () => CHAIR }] } });
w.confirmAnswers.push(true);
w.dispatchEvent(drop);
await tick(5);
ok(view.parts.length === 11 && /Walnut dining chair/.test($('.pp-title').textContent) && drop.defaultPrevented, 'drop a .json file → imported');
// Dropping a project file opens it as a project.
const drop2 = new w.Event('drop', { bubbles: true, cancelable: true });
Object.defineProperty(drop2, 'dataTransfer', { value: { types: ['Files'], files: [{ name: 'p.makercad.json', type: 'application/json', text: async () => JSON.stringify(saved) }] } });
w.dispatchEvent(drop2);
await tick(5);
ok(view.parts.length === 19 && /Opened p\.makercad\.json/.test($('#hint').textContent), `drop a .makercad.json → opened as a project (${$('#hint').textContent})`);
// postMessage, allowlisted origin.
const replies = [];
const msg = (origin, data) => { const e = new w.Event('message'); Object.defineProperty(e, 'data', { value: data }); Object.defineProperty(e, 'origin', { value: origin }); Object.defineProperty(e, 'source', { value: { postMessage: (m, o) => replies.push([m, o]) } }); w.dispatchEvent(e); };
w.confirmAnswers.push(true);
msg('http://localhost:3000', { type: 'maker-cad.import', requestId: 7, payload: JSON.parse(TABLE) });
await tick(5);
ok(view.parts.length === 11 && replies.at(-1)?.[0].ok === true && replies.at(-1)[0].requestId === 7 && replies.at(-1)[0].parts === 11 && replies.at(-1)[1] === 'http://localhost:3000', 'postMessage from localhost:3000 imports and replies {ok, parts, requestId}');
const nReplies = replies.length;
msg('http://evil.example', { type: 'maker-cad.import', payload: JSON.parse(CHAIR) });
await tick(5);
ok(view.parts.length === 11 && replies.length === nReplies && /not allowlisted/.test($('#hint').textContent), 'postMessage from another origin is ignored');
msg('http://127.0.0.1:3000', { type: 'maker-cad.import', payload: { url: `http://127.0.0.1:${port}/cad/sample.json` } });
await tick(50);
for (let i = 0; i < 50 && replies.length === nReplies; i++) await tick(10);
ok(view.parts.length === 19 && replies.at(-1)?.[0].ok === true, 'postMessage {payload:{url}} from 127.0.0.1:3000 fetches + imports');

// ——— ?import= without CORS → proxy fallback ———
fetchLog = [];
const nocors = `http://127.0.0.1:${port}/nocors/sample.json`;
const w2 = boot(`http://127.0.0.1:5173/?import=${encodeURIComponent(nocors)}`);
await csgUp(w2);
await w2.__makerImport.ready;
for (let i = 0; i < 100 && w2.__view.parts.length !== 19; i++) await tick(10);
ok(w2.__view.parts.length === 19 && fetchLog.length === 2 && fetchLog[1].startsWith('/__import?url='), `no CORS → falls back to the /__import proxy (${fetchLog.join(' , ').slice(0, 120)})`);
// ?import= of a missing file → error in the panel.
const w3 = boot(`http://127.0.0.1:5173/?import=${encodeURIComponent(`http://127.0.0.1:${port}/cad/missing.json`)}`);
await csgUp(w3);
await w3.__makerImport.ready;
ok(w3.__view.parts.length === 0 && /HTTP 404/.test(w3.document.querySelector('[data-testid="import-errors"]')?.textContent ?? ''), `missing file → “${w3.document.querySelector('[data-testid="import-errors"] li')?.textContent}”`);

server.close(); proxy.close();
console.log(fails ? `${fails} FAILED` : 'UI import: all passed');
process.exit(fails ? 1 : 0);
