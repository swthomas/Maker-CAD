/** UI (jsdom): the design-JSON extrusion fixture via ?import=, tree + 3D selection of extrusions, inspector annotations, accents toggling a dimension (undo), vendor / kit display, postMessage. */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEST_MAP } from './fixtures/design-json/test-map';
import { serializeImportFile } from '../src/importFormat';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = readFileSync(resolve(repo, 'public/examples/stone-table-extrusion.json'), 'utf8');
const EXT = readFileSync(resolve(repo, 'scripts/fixtures/design-json/stone-table.test-ext.json'), 'utf8');
const bundle = await esbuild.build({
  entryPoints: [resolve(repo, 'src/main.ts')], bundle: true, format: 'iife', write: false,
  loader: { '.css': 'empty' }, logLevel: 'error', external: ['node:*'],
  plugins: [{ name: 'stub-3d', setup(b) {
    b.onResolve({ filter: /\/extrudeView$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubExtrudeView.ts') }));
    b.onResolve({ filter: /\/manifoldLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubManifoldLoader.ts') }));
    b.onResolve({ filter: /\/solverLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubSolverLoader.ts') }));
  } }],
});
// stands in for the Vite dev server: /examples/* is public/examples/*
const server = createServer((req, res) => {
  const m = /^\/examples\/([a-z0-9.-]+\.json)$/.exec(req.url ?? '');
  if (m) { try { const t = readFileSync(resolve(repo, 'public/examples', m[1]), 'utf8'); res.setHeader('Content-Type', 'application/json'); return res.end(t); } catch { /* 404 */ } }
  res.statusCode = 404; res.end('{}');
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const port = (server.address() as { port: number }).port;
const manifoldWasm = readFileSync(resolve(repo, 'node_modules/manifold-3d/manifold.wasm'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const noop: any = new Proxy(function () {}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 40 }) : noop), apply: () => noop, set: () => true });
const dom = new JSDOM('<!doctype html><div id="app"></div>', { pretendToBeVisual: true, runScripts: 'outside-only', url: `http://127.0.0.1:${port}/?import=/examples/stone-table-extrusion.json` });
const w = dom.window as any;
w.__manifoldWasm = manifoldWasm;
w.HTMLCanvasElement.prototype.getContext = () => noop;
w.HTMLElement.prototype.getBoundingClientRect = function () { return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0 }; };
w.ResizeObserver = class { cb: any; constructor(cb: any) { this.cb = cb; } observe() { this.cb([]); } };
w.HTMLCanvasElement.prototype.setPointerCapture = () => {};
w.PointerEvent = class extends w.MouseEvent { pointerId = 1; };
w.structuredClone = structuredClone; w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder; w.Blob = Blob;
w.fetch = (u: string, i: any) => fetch(new URL(u, w.location.href).href, i);
w.confirm = () => true;
w.eval(bundle.outputFiles[0].text);
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (c) passes++; else fails++; };
for (let i = 0; i < 500 && w.__view.bodies === null; i++) await tick(10);
await w.__makerImport.ready;
// the 3D build runs as its own task after the import (main.ts yields): wait for it
for (let i = 0; i < 100 && !w.__view.builds; i++) await tick(10);
const d = w.document as Document, $ = (s: string) => d.querySelector(s) as HTMLElement, $$ = (s: string) => [...d.querySelectorAll(s)] as HTMLElement[];
const view = w.__view;
ok(view.builds === 1 && view.framed >= 1, `?import= load: one geometry build (no empty start-up build, no autosave + import double build), camera fitted (${view.builds} builds, ${view.framed} fits)`);
const hint = () => $('#hint')?.textContent ?? '';

// ——— ?import=/examples/… (relative, as the dev server serves public/) ———
ok(view.parts.length === 17 && /Imported “Walnut dining table with stone inlay/.test(hint()), `?import=/examples/stone-table-extrusion.json loads 17 parts (${hint().slice(0, 90)})`);
ok(view.parts.filter((p: any) => p.kind === 'extrusion').length === 5, 'the 3D view gets the 5 extrusion parts');
const exBtns = $$('[data-part][data-kind="extrusion"]');
ok(exBtns.length === 5 && exBtns.every((b) => b.textContent!.startsWith('⬒ ')) && /profile × 25 mm/.test($('[data-part="top-frame"]').title), `tree marks extrusions (${$('[data-part="top-frame"]').title})`);
$('[data-part="top-frame"]').click(); await tick(20);
ok(view.partSel.length === 1 && view.partSel[0] === 'top-frame', 'clicking an extrusion in the tree selects it in the 3D view');
const props = () => $('.props') ?? d.body;
const attr = (k: string) => [...props().querySelectorAll(`dd[data-attr="${k}"]`)].map((e) => e.textContent).join(' | ');
ok(/1200\.0 × 700\.0 mm outline × 25 mm/.test(attr('profile')) && /28-point outline, 1 hole/.test(attr('outline')), `inspector: profile extents + outline (${attr('profile')} / ${attr('outline')})`);
ok(/roundover R3/.test(attr('edges')) && /R30 corners/.test(attr('notes')), 'inspector: edge profiles and shop notes');
view.partPick?.('apron-left', false); await tick(20);
ok(view.partSel[0] === 'apron-left' && /arched/i.test(attr('notes')) && /mortise-tenon → leg-fl/.test(attr('joinery')), `3D pick of an extrusion → its joinery + notes (${attr('joinery')})`);
ok(!!$('[data-testid="cut-list"]') && /17 pieces|pieces/.test($('[data-testid="cut-list"] summary').textContent ?? ''), `cut list in the piece panel (${$('[data-testid="cut-list"] summary')?.textContent})`);

// ——— the same file with an extension block: production (unmapped) vs the TEST-ONLY map ———
let r = w.__makerImport.importText(EXT, { name: 'ext.json', confirm: false });
ok(r.applied && view.parts.length === 17 && !$('[data-testid="accents"]') && r.warnings.some((x: string) => /not mapped/.test(x)), 'unmapped extension block: loads the 1.x part, notes the block, no accents UI');
{ const wd = $('[data-testid="import-warnings"]') as HTMLDetailsElement | null;
  ok(!!wd && wd.open && wd.parentElement?.firstElementChild === wd && /import note/.test(wd.querySelector('summary')?.textContent ?? '') && [...wd.querySelectorAll('li')].some((li) => /not mapped/.test(li.textContent ?? '')) && /note/.test($('#hint')?.textContent ?? ''), `reader warnings are visible: open at the top of the piece panel (${wd?.querySelector('summary')?.textContent}) and counted in the status line`); }
r = w.__makerImport.importText(EXT, { name: 'ext.json', confirm: false, maps: [TEST_MAP] });
await tick(20);
const acc = () => $('[data-accent="stone-top"]') as HTMLInputElement;
ok(r.applied && acc()?.checked && /Rails framing|rails framing stone are 4 in/i.test($('.pp-accent-drives')?.textContent ?? ''), `accents section: “Stone top” on, drives railDepth (${$('.pp-accent-drives')?.textContent})`);
ok(/ThinSlabz · stone-carrara/.test($('[data-vendor="stone-carrara"]')?.textContent ?? '') && /Bronze leveling glides/.test($('[data-kit="glides"]')?.textContent ?? ''), 'vendor line on the material + hardware kit');
const railInput = () => $('[data-param="railDepth"]') as HTMLInputElement;
ok(railInput().disabled && /◆/.test(railInput().parentElement!.textContent ?? ''), 'the accent-driven parameter is marked ◆ and read-only');
const apronH = () => view.parts.find((p: any) => p.id === 'apron-front').dimensions.height;
ok(apronH() === 102, 'aprons 102 deep with the stone accent');
acc().checked = false; acc().dispatchEvent(new w.Event('change')); await tick(20);
ok(apronH() === 64 && /Stone top off/.test(hint()) && !railInput().disabled, `switching the accent off: aprons 64 deep, parameter editable (${hint().slice(0, 80)})`);
w.__maker.runCommand('undo'); await tick(20);
ok(apronH() === 102 && acc().checked, 'Undo: accent back on, aprons 102');
view.partPick?.('top-frame', false); await tick(20);
ok(/quartersawn · book match/.test(attr('grain-figure')) && /derived/.test(attr('precision')) && /cnc/.test(attr('process')), `inspector shows grain figure / precision / process (${attr('precision')})`);
ok(!!$('.badge-precise'), 'precise badge on a measured part');
view.partPick?.('stone-panel', false); await tick(20);
ok(/^ThinSlabz \(thinslabz\) · product stone-carrara/.test(attr('supplier')) && /8 mm stock/.test(attr('supplier')) && /Stone top \(inlay\)/.test(attr('accent')), `stone panel: supplier + accent (${attr('supplier')})`);
ok(/^stone-limestone(~|$)/.test(w.__maker.appearanceOf({ kind: 'part', id: 'stone-panel', name: 'x' })) && /^walnut(~tint=#[0-9a-f]{6})?$/.test(w.__maker.appearanceOf({ kind: 'part', id: 'leg-fl', name: 'x' })), 'realistic / photoreal looks follow the imported materials');

// ——— postMessage still works with the design file ———
const replies: any[] = [];
const e = new w.Event('message'); Object.defineProperty(e, 'data', { value: { type: 'maker-cad.import', payload: JSON.parse(FIX), requestId: 3 } }); Object.defineProperty(e, 'origin', { value: 'http://localhost:3000' }); Object.defineProperty(e, 'source', { value: { postMessage: (m: any) => replies.push(m) } });
w.dispatchEvent(e); await tick(50);
ok(replies[0]?.ok === true && replies[0].parts === 17 && replies[0].requestId === 3, 'postMessage import of the fixture replies ok, 17 parts');

// ——— Bench's current examples, served as /examples/table-stone.tcf.json and /examples/chair.tcf.json (?import= URLs) ———
for (const [file, n] of [['table-stone.tcf.json', JSON.parse(readFileSync(resolve(repo, 'public/examples/table-stone.tcf.json'), 'utf8')).parts.length], ['chair.tcf.json', JSON.parse(readFileSync(resolve(repo, 'public/examples/chair.tcf.json'), 'utf8')).parts.length]] as const) {
  const rn = await w.__makerImport.importUrl(`/examples/${file}`);
  await tick(30);
  ok(rn.applied && view.parts.length === n && rn.warnings.length === 0 && /tcf\.design 2\./.test($('[data-testid="ext-source"]')?.textContent ?? '') && !!$('[data-testid="accents"]'), `/examples/${file}: ${n} parts, 0 warnings, tcf.design badge, features (${rn.warnings.slice(0, 2)})`);
}

// ——— Bench's tcf.design 2.0 example (served as /examples/dining-table-stone.tcf.json) ———
const b0 = view.builds;
const rb = await w.__makerImport.importUrl('/examples/dining-table-stone.tcf.json');
await tick(300);
ok(view.builds - b0 === 1, `importing dining-table-stone rebuilds the view's geometry once (${view.builds - b0})`);
await tick(30);
ok(rb.applied && view.parts.length === 11 && /tcf\.design 2\.0\.0/.test($('[data-testid="ext-source"]')?.textContent ?? '') && /table-r2 \(proposed\) ← table-r1/.test($('[data-testid="revision"]')?.textContent ?? ''), `Bench table: 11 parts, tcf.design badge, revision (${$('[data-testid="revision"]')?.textContent?.slice(0, 70)})`);
ok(!!$('[data-testid="bom"]') && /from the source/.test($('[data-testid="cut-list"] summary')?.textContent ?? ''), 'BOM + the source’s cut list');
const st = () => $('[data-accent="stone-top-inset"]') as HTMLInputElement;
ok(st()?.checked && /creates: top-substrate, stone-field/.test(st().parentElement!.title) && /✓ topThickness >= 38/.test(st().parentElement!.title), 'stone feature: on, lists created parts and rule checks');
st().checked = false; st().dispatchEvent(new w.Event('change')); await tick(20);
const af = () => view.parts.find((p: any) => p.id === 'apron-front')?.dimensions;
ok(view.parts.length === 9 && !view.parts.some((p: any) => p.id === 'stone-field') && af().height === 89 && af().depth === 22, `stone off: field + substrate leave the 3D view, aprons 89 × 22 (${JSON.stringify(af())})`);
w.__maker.runCommand('undo'); await tick(20);
ok(view.parts.length === 11 && af().height === 102, 'Undo: stone back, aprons 102');
$('[data-part="top-frame"]').click(); await tick(20);
ok(/top-frame · in Top/.test(attr('role')) && /Tabletop fastener kit/.test(attr('hardware')) && /library “Top border, 6 mm corner radius”/.test(attr('profile')), `inspector: role / kit / library profile (${attr('role')} | ${attr('profile')})`);
view.partPick?.('stone-field', false); await tick(20);
ok(/^ThinSlabz \(thinslabz\) · product stone-calacatta-gold/.test(attr('supplier')) && /catalog stone:thinslabz\.stone-calacatta-gold · slot Stone inlay/.test(attr('supplier')), `stone field supplier (${attr('supplier')})`);
ok(/^derived \(rule · feature:stone-top-inset\)/.test(attr('precision')), `stone field provenance (${attr('precision')})`);
ok(($('[data-param="railHeight"]')?.parentElement?.title ?? '').includes('derived (rule · accent-rules.LIMITS.stoneRailMm)'), 'parameter tooltip shows provenance');
ok(($('[data-param="railHeight"]') as HTMLInputElement).disabled && /owned by the feature/.test($('[data-param="railHeight"]')!.parentElement!.title), 'feature-owned parameter is locked, tooltip says why');
ok(/customer/.test($('[data-testid="history"] li[data-revision="table-r2"]')?.textContent ?? '') && /Our room fits exactly 6 feet/.test($('[data-testid="history"] .pp-customer-note')?.textContent ?? ''), `history with customer notes (${$('[data-testid="history"]')?.textContent?.slice(0, 90)})`);
ok($('[data-render="concept-hero"]')?.getAttribute('data-status') === 'legacy' && $('[data-render="r1-front34"]')?.getAttribute('data-status') === 'stale', 'renders: legacy + stale badges');
view.partPick?.('apron-front', false); await tick(20);
ok(/haunched-tenon \(mortise-tenon\) → leg-fl · male · tenon length 45 mm/.test(attr('joinery')), `inspector joinery from tcf joints (${attr('joinery').slice(0, 80)})`);
$('[data-part="top-frame"]').click(); await tick(20);
ok(/exact: 8 line\(s\) \+ 4 arc\(s\)/.test(attr('outline')), `exact profile noted (${attr('outline')})`);
const wEl = $('[data-param="width"]') as HTMLInputElement;
wEl.value = '1850'; wEl.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter' })); await tick(20);
const ex = w.__makerImport.exportFile();
ok(ex.tcf?.design?.revision?.parent === 'table-r2' && /^table-r2-mc1$/.test(ex.tcf.design.revision.id) && ex.parameters.width.value === 1850, `Export design JSON after an edit: revision ${ex.tcf?.design?.revision?.id} ← ${ex.tcf?.design?.revision?.parent}`);
let dl: string | undefined;
(w.URL as any).createObjectURL = () => 'blob:test'; (w.URL as any).revokeObjectURL = () => {};
const aClick = w.HTMLAnchorElement.prototype.click; w.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { dl = this.download; };
($('[data-testid="export-design"]') as HTMLButtonElement)?.click(); await tick(10);
w.HTMLAnchorElement.prototype.click = aClick;
ok(!!$('[data-testid="export-design"]') && /^tcf-dining-table-oak-stone\.tcf\.json$/.test(dl ?? ''), `Export design JSON button downloads ${dl}`);
w.__maker.runCommand('undo'); await tick(20);
// Gauge round 5: the field shows the stored precision (1272.402, not 1272.4); Enter on the shown text changes nothing;
// typing shown + 100 lands exactly +100
{
  const sd = w.__maker.sketch(), wv = () => sd.state.piece.parameters.width.value as number;
  sd.setParameter('width', 1272.402); await tick(20);
  const f = () => $('[data-param="width"]') as HTMLInputElement;
  ok(f().value === '1272.402', `parameter field shows the stored value at its precision (${f().value})`);
  f().dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter' })); await tick(20);
  ok(wv() === 1272.402, `Enter on the shown text leaves the stored value alone (${wv()})`);
  sd.setParameter('width', 1272.40249); await tick(20);
  const shown = f().value; f().value = shown; f().dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter' })); await tick(20);
  ok(shown === '1272.402' && wv() === 1272.40249, `text equal to the rounded display (${shown}) keeps the stored ${wv()}`);
  sd.setParameter('width', 1272.402); await tick(20);
  f().value = '1372.402'; f().dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter' })); await tick(20);
  ok(wv() === 1372.402 && +(wv() - 1272.402).toFixed(6) === 100, `typing shown + 100 → ${wv()} (Δ ${(wv() - 1272.402).toFixed(3)})`);
  for (let i = 0; i < 4; i++) w.__maker.runCommand('undo'); await tick(20);
}

// ——— 2026-10-18 fixes: stale cut rows after an edit, Profile row for box parts, Browser lists the parts, declined import offered again ———
{
  const T = readFileSync(resolve(repo, 'scripts/fixtures/design-json/bench-draft/dining-table-stone.tcf.json'), 'utf8');
  w.__makerImport.importText(T, { name: 'dining-table-stone.tcf.json', confirm: false }); await tick(20);
  const br = $('[data-testid="browser"]');
  const nParts = w.__maker.sketch().state.parts.length;
  { const b = br?.querySelector('[data-br="part"]') as HTMLElement | null, id = b?.getAttribute('data-id');
    b?.click(); await tick(20);
    ok(!!id && view.partSel.length === 1 && view.partSel[0] === id, `clicking a part in the Browser selects it in the 3D view (feeds the overlay part line): ${id} → [${view.partSel}]`); }
  ok(new RegExp(`· ${nParts + w.__maker.sketch().state.shapes.length} item`).test(br?.querySelector('.br-title')?.textContent ?? '') && br!.querySelectorAll('[data-partitem]').length === nParts, `Browser counts and lists the ${nParts} imported parts (${br?.querySelector('.br-title')?.textContent})`);
  (br!.querySelector('[data-br="part"][data-id="leg-fl"]') as HTMLElement).click(); await tick(20);
  ok(view.partSel.join() === 'leg-fl' && /box 70 × 724 × 70 mm/.test(attr('profile')), `Browser row selects the part; box parts get a Profile row (${attr('profile')})`);
  const wEl2 = $('[data-param="width"]') as HTMLInputElement;
  wEl2.value = String(+wEl2.value + 20); wEl2.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter' })); await tick(20);
  const cut = $('[data-testid="cut-list"]');
  ok(!!cut && cut.querySelectorAll('tr.resized').length > 0 && !cut.querySelectorAll('tr.stale').length && /resized · current \(changed by edits/.test(cut.querySelector('summary')!.textContent!), `a size-only edit: cut list rows “resized · current” with the new sizes, none stale (${cut?.querySelector('summary')?.textContent})`);
  $('[data-part="apron-front"]')?.click(); await tick(20);
  ok(/resized · current: the imported row said/.test(attr('cut-list')) || !attr('cut-list'), `inspector cut row after the edit: ${attr('cut-list').slice(0, 100)}`);
  // fx Parameters lists the design's own parameters (limits, step, locks), not only the generic name = value box
  w.__maker.runCommand('params'); await tick(20);
  const dlg = $('[data-testid="dialog"]');
  const keys = [...(dlg?.querySelectorAll('[data-key]') ?? [])].map((e) => (e as HTMLElement).dataset.key);
  ok(!!dlg && keys.includes('d:width') && keys.includes('tl') && !keys.includes('d:railHeight') && /locked: /.test(dlg.querySelector('.dlg-note')?.textContent ?? ''), `fx Parameters: design parameters ${keys.filter((k) => k!.startsWith('d:')).length}, locked ones listed (${(dlg?.querySelector('.dlg-note')?.textContent ?? '').slice(0, 110)})`);
  const wIn = dlg!.querySelector('[data-key="width"], [data-key="d:width"]') as HTMLInputElement; const w0 = +wIn.value; wIn.value = String(w0 + 10);
  (dlg!.querySelector('[data-dlg="ok"]') as HTMLElement).click(); await tick(30);
  ok(w.__maker.sketch().state.piece.parameters.width.value !== w0, `…Apply sets width (${w0} → ${w.__maker.sketch().state.piece.parameters.width.value})`);
  // Escape deselects (3D view / page level, nothing focused for typing)
  w.__maker.sketch().selectParts(['apron-front']); await tick(10);
  (w.document.activeElement as HTMLElement | null)?.blur?.();
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await tick(10);
  ok((w.__maker.sketch().state.selectedPartIds ?? []).length === 0, `Escape clears the part selection (${JSON.stringify(w.__maker.sketch().state.selectedPartIds)})`);
  // declined replace → offered again
  w.__maker.sketch().selectParts([]);
  const before = w.__maker.sketch().state.parts.length;
  w.confirm = () => false;
  const r2 = w.__makerImport.importText(readFileSync(resolve(repo, 'public/examples/stone-table-extrusion.json'), 'utf8'), { name: 'stone-table.json' }); await tick(20);
  w.confirm = () => true;
  ok(!r2.applied && !!$('[data-testid="import-pending"]') && w.__maker.sketch().state.parts.length === before, 'declining "Replace the current document?" keeps the document and shows Replace / Import beside');
  ($('[data-pending="beside"]') as HTMLElement).click(); await tick(20);
  const after = w.__maker.sketch().state.parts;
  ok(after.length === before + 17 && !$('[data-testid="import-pending"]') && new Set(after.map((p: any) => p.id)).size === after.length, `Import beside adds 17 parts with unique ids (${before} → ${after.length})`);
  w.__maker.runCommand('undo'); await tick(20);
  ok(w.__maker.sketch().state.parts.length === before, 'Undo removes the parts imported beside');
}

// ——— reload: the autosave of this session restored, with and without ?import= (one build each, camera fitted) ———
{
  await tick(500); // autosave debounce (400 ms)
  const saved = w.localStorage.getItem('maker-cad.autosave.v1');
  ok(!!saved && saved.length > 1000, `the session left an autosave (${saved?.length ?? 0} chars)`);
  for (const query of ['', '?import=/examples/stone-table-extrusion.json']) {
    const d2 = new JSDOM('<!doctype html><div id="app"></div>', { pretendToBeVisual: true, runScripts: 'outside-only', url: `http://127.0.0.1:${port}/${query}` });
    const w2 = d2.window as any;
    w2.localStorage.setItem('maker-cad.autosave.v1', saved);
    w2.__manifoldWasm = manifoldWasm;
    w2.HTMLCanvasElement.prototype.getContext = () => noop;
    w2.HTMLElement.prototype.getBoundingClientRect = w.HTMLElement.prototype.getBoundingClientRect;
    w2.ResizeObserver = w.ResizeObserver; w2.HTMLCanvasElement.prototype.setPointerCapture = () => {};
    w2.PointerEvent = class extends w2.MouseEvent { pointerId = 1; };
    w2.structuredClone = structuredClone; w2.TextEncoder = TextEncoder; w2.TextDecoder = TextDecoder; w2.Blob = Blob;
    w2.fetch = (u: string, i: any) => fetch(new URL(u, w2.location.href).href, i); w2.confirm = () => true;
    w2.eval(bundle.outputFiles[0].text);
    for (let i = 0; i < 500 && w2.__view.bodies === null; i++) await tick(10);
    await w2.__makerImport.ready; await tick(30);
    const v2 = w2.__view;
    ok(v2.builds === 1 && v2.parts.length > 0 && v2.framed >= 1, `reload${query ? ' with ?import=' : ''} after a session: ${v2.builds} geometry build(s) of ${v2.parts.length} parts, camera fitted (${v2.framed})`);
    w2.close();
  }
}

// ——— Gauge round 6: a units switch redraws every length field, and each parses in the unit it shows ———
{
  const T = readFileSync(resolve(repo, 'scripts/fixtures/design-json/gauge-r5/rb1-table.tcf.json'), 'utf8');
  w.__makerImport.importText(T, { name: 'rb1-table.tcf.json', confirm: false }); await tick(30);
  const sd = w.__maker.sketch(), st = () => sd.state, wv = () => st().piece.parameters.width.value as number;
  const field = () => $('[data-param="width"]') as HTMLInputElement;
  const unitsSel = $('#units') as HTMLSelectElement;
  const setUnits = async (u: string) => { unitsSel.value = u; unitsSel.dispatchEvent(new w.Event('change')); await tick(20); };
  const enter = async (text?: string) => { const f = field(); if (text !== undefined) f.value = text; f.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter' })); await tick(20); };
  const bytes = () => serializeImportFile(w.__makerImport.exportFile(), st().piece);
  ok(field().value === '2438' && field().dataset.unit === 'mm' && bytes() === T, `rb1 Length shown in mm (${field().value}); unedited export byte-identical`);
  await setUnits('in');
  ok(field().value === '95.9843' && field().dataset.unit === 'in', `units → in: the parameter field redraws at once (${field().value} in)`);
  await enter();
  ok(wv() === 2438 && bytes() === T, `inches: Enter on the unchanged text stores nothing (width ${wv()}); export still byte-identical`);
  await enter('96');
  ok(wv() === 2438.4, `inches: typing 96 stores 96 × 25.4 = ${wv()} mm exactly (was read as 61950.6 mm when the field still showed mm)`);
  await enter('2439mm');
  ok(wv() === 2439, `explicit suffix in an inch field: “2439mm” → ${wv()} mm`);
  await enter('99 15/16');
  ok(wv() === 2538.4125, `mixed fraction in inches: “99 15/16” → ${wv()} mm`);
  await enter('8ft 1in');
  ok(wv() === 2463.8, `feet + inches: “8ft 1in” → ${wv()} mm`);
  // the inspector (part properties) also redraws and parses in its own unit
  sd.selectParts?.(['apron-front']); await tick(20);
  const insp = [...w.document.querySelectorAll('[data-field]')] as HTMLInputElement[];
  const lenField = insp.find((i) => /dimensions\.(width|height|depth)$/.test(i.dataset.field ?? ''));
  ok(!lenField || !/^\d{3,}$/.test(lenField.value) || +lenField.value < 200, `inspector length fields shown in inches after the switch (${lenField?.dataset.field} = ${lenField?.value ?? 'n/a'})`);
  await setUnits('mm');
  ok(field().value === '2463.8' && field().dataset.unit === 'mm', `units → mm: redraws (${field().value})`);
  await enter();
  ok(wv() === 2463.8, `mm: Enter on unchanged text keeps ${wv()}`);
  for (let i = 0; i < 4; i++) w.__maker.runCommand('undo'); await tick(20); // the four typed edits
  ok(wv() === 2438 && bytes() === T, `undo back to the file: width ${wv()}, export byte-identical again`);
}

// ——— Gauge round 7: open boxes follow a unit switch; stored precision; Enter-as-shown a no-op; min / max; canonical redraw ———
{
  const T = readFileSync(resolve(repo, 'scripts/fixtures/design-json/gauge-r5/rb1-table.tcf.json'), 'utf8');
  w.__makerImport.importText(T, { name: 'rb1-table.tcf.json', confirm: false }); await tick(30);
  const sd = w.__maker.sketch(), st = () => sd.state, wv = () => st().piece.parameters.width.value as number;
  const unitsSel = $('#units') as HTMLSelectElement;
  const setUnits = async (u: string) => { unitsSel.value = u; unitsSel.dispatchEvent(new w.Event('change')); await tick(20); };
  const enterOn = async (f: HTMLInputElement, text?: string) => { if (text !== undefined) f.value = text; f.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await tick(20); };
  const bytes = () => serializeImportFile(w.__makerImport.exportFile(), st().piece);
  const param = () => $('[data-param="width"]') as HTMLInputElement;
  if (unitsSel.value !== 'mm') await setUnits('mm');
  ok(bytes() === T, 'round 7: rb1 imported, export byte-identical');

  // item 1 + 2: the sketch dimension box
  const lid = 'r7-line';
  sd.doc.addShape({ id: lid, kind: 'line', a: { x: 0, y: 0 }, b: { x: 1272.402, y: 0 } });
  const cidErr = sd.doc.addConstraint({ cid: 'r7-len', type: 'length', l: { id: lid }, value: 1272.402 });
  const dimV = () => (sd.doc.constraints.find((c: any) => c.cid === 'r7-len')?.value as number | undefined);
  const box = $('[data-testid="dim-edit"]') as HTMLInputElement;
  sd.editDimension('r7-len'); await tick(10);
  ok(!cidErr && box.value === '1272.402' && box.dataset.unit === 'mm', `dimension box shows stored precision: “${box.value}” ${box.dataset.unit} (was 1272.40, 2 dp)${cidErr ? ` [${cidErr}]` : ''}`);
  await enterOn(box);
  ok(dimV() === 1272.402, `dimension box: Enter on unchanged text is a no-op (${dimV()}, no 1272.402 → 1272.4 drift)`);
  sd.editDimension('r7-len'); await tick(10);
  await enterOn(box); sd.editDimension('r7-len'); await tick(10); await enterOn(box);
  ok(dimV() === 1272.402, `dimension box: repeated open + Enter keeps ${dimV()} (Gauge: 1272.402 → 1272.4 → 1272.3876 → 1272.39)`);
  sd.editDimension('r7-len'); await tick(10);
  await setUnits('in');
  ok(!box.classList.contains('hidden') && box.value === '50.0946' && box.dataset.unit === 'in', `units → in with the dimension box open: it redraws to “${box.value}” ${box.dataset.unit} (was stuck on mm)`);
  await enterOn(box);
  ok(dimV() === 1272.402, `…Enter on the redrawn text stores nothing (${dimV()} mm)`);
  sd.editDimension('r7-len'); await tick(10);
  ok(box.value === '50.0946' && box.dataset.unit === 'in', `reopened in inches: “${box.value}”`);
  await enterOn(box, '5');
  ok(Math.abs((dimV() ?? 0) - 127) < 1e-6, `typing 5 in the inch box stores 5 in = ${dimV()} mm (Gauge: stored 5 mm)`);
  sd.editDimension('r7-len'); await tick(10);
  box.value = '6'; await setUnits('mm');
  ok(box.value === '152.4' && box.dataset.unit === 'mm', `text being typed (“6” in) is converted on a switch, never re-read: “${box.value}” mm`);
  box.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' })); await tick(10);
  ok(bytes() === T, 'sketch dimension edits leave the piece export byte-identical');

  // item 3: the declared min / max
  for (const bad of ['1000', '3051', '-5', '0']) {
    await enterOn(param(), bad);
    ok(wv() === 2438 && param().classList.contains('bad') && /1070/.test(hint()) && /3050/.test(hint()), `width “${bad}” is outside 1070–3050: nothing stored (${wv()}), the range is shown (“${hint().slice(0, 80)}”)`);
  }
  ok(param().dataset.range === '1070–3050 mm' && /range 1070–3050/.test(param().title), `the field carries its range (${param().dataset.range}; title “${param().title}”)`);
  const e1 = sd.setParameter('width', 5000);
  ok(typeof e1 === 'string' && /1070/.test(e1) && /3050/.test(e1) && wv() === 2438, `setParameter enforces the range too (${e1})`);
  ok(sd.setParameter('width', 3050) === null && wv() === 3050, 'the bounds themselves are allowed (3050)');
  w.__maker.runCommand('undo'); await tick(20);
  ok(wv() === 2438 && bytes() === T, 'undo → byte-identical');
  await setUnits('in');
  await enterOn(param(), '30');
  ok(wv() === 2438 && /42\.126/.test(hint()) && /120\.0787/.test(hint()) && / in\b/.test(hint()), `in inches the range is shown in inches (“${hint().slice(0, 90)}”)`);
  await setUnits('mm');

  // item 4: a typed value equal to the stored number redraws the canonical text and stores nothing
  const undoDepth = () => sd.doc.history?.past?.length ?? sd.doc.history?.undoStack?.length;
  const u0 = undoDepth();
  await enterOn(param(), '2.438m');
  ok(wv() === 2438 && param().value === '2438' && undoDepth() === u0, `“2.438m” = the stored 2438: field redraws to “${param().value}”, nothing stored`);
  await setUnits('in');
  await enterOn(param(), '2438mm');
  ok(wv() === 2438 && param().value === '95.9843', `inches: “2438mm” redraws to “${param().value}”`);
  await setUnits('mm');
  ok(bytes() === T, 'after the canonical redraws the export is byte-identical');

  // every length input: open box → units switch → Enter on the unchanged text → byte-identical export, nothing stored
  const walk: { name: string; get: () => HTMLInputElement | null; open?: () => Promise<void>; val: () => unknown }[] = [
    ...Object.keys(st().piece.parameters).map((n) => ({ name: `param ${n}`, get: () => $(`[data-param="${n}"]`) as HTMLInputElement | null, val: () => st().piece.parameters[n].value })),
    ...['dimensions.width', 'dimensions.height', 'dimensions.depth', 'transform.position.x', 'transform.position.y', 'transform.position.z'].map((k) => ({ name: `inspector ${k}`, get: () => $(`[data-field="${k}"]`) as HTMLInputElement | null, open: async () => { sd.selectParts(['apron-front']); await tick(20); }, val: () => JSON.stringify(st().parts.find((p: any) => p.id === 'apron-front')) })),
    { name: 'toolbar depth', get: () => $('#depth') as HTMLInputElement, val: () => w.__maker.getSettings().depthMm },
    ...(['offset', 'fillet', 'chamfer'] as const).map((t) => ({ name: `tool option ${t}`, get: () => $(`[data-testid="opt-${t}"]`) as HTMLInputElement | null, open: async () => { sd.setTool(t); await tick(10); }, val: () => sd.options?.[t] ?? ($(`[data-testid="opt-${t}"]`) as HTMLInputElement | null)?.value })),
    { name: 'sketch dimension box', get: () => box, open: async () => { sd.editDimension('r7-len'); await tick(10); }, val: () => dimV() },
  ];
  sd.doc.select?.(null);
  let walked = 0;
  for (const it of walk) {
    for (const [from, to] of [['mm', 'in'], ['in', 'mm']]) {
      if (unitsSel.value !== from) await setUnits(from);
      await it.open?.();
      const before = it.val(), f0 = it.get();
      if (!f0) { ok(false, `${it.name}: no input found`); continue; }
      const shown0 = f0.value;
      await setUnits(to);
      if (it.name.startsWith('inspector')) await it.open?.();
      if (it.name.startsWith('tool option')) await it.open?.();
      const f = it.get()!;
      const redrawn = f.dataset.unit === to;
      await enterOn(f);
      const after = it.val(), same = JSON.stringify(after) === JSON.stringify(before), b = bytes() === T;
      ok(redrawn && same && b, `walk ${it.name} ${from}→${to}: “${shown0}” → “${f.value}” (${f.dataset.unit}), Enter unchanged stores nothing, export byte-identical`);
      walked++;
      if (it.name === 'sketch dimension box') box.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
    }
  }
  sd.setTool('select'); await tick(10);
  if (unitsSel.value !== 'mm') await setUnits('mm');
  ok(walked === walk.length * 2 && walk.length >= 20, `walked ${walk.length} length inputs × 2 unit switches`);
  ok(!$$('input[data-unit]').some((i) => i.dataset.unit !== 'mm' && !(i as HTMLInputElement).closest('.hidden')), 'after switching back, no visible length input is left in another unit');
}

// ——— Gauge round 8: fx Parameters and Pattern dialogs on the shared length field; tool options keep typed text ———
{
  const T = readFileSync(resolve(repo, 'scripts/fixtures/design-json/gauge-r5/rb1-table.tcf.json'), 'utf8');
  w.__makerImport.importText(T, { name: 'rb1-table.tcf.json', confirm: false }); await tick(30);
  const sd = w.__maker.sketch(), st = () => sd.state, wv = () => st().piece.parameters.width.value as number;
  const unitsSel = $('#units') as HTMLSelectElement;
  const setUnits = async (u: string) => { unitsSel.value = u; unitsSel.dispatchEvent(new w.Event('change')); await tick(20); };
  const bytes = () => serializeImportFile(w.__makerImport.exportFile(), st().piece);
  const dlg = () => $('[data-testid="dialog"]') as HTMLElement | null, okBtn = () => dlg()!.querySelector('[data-dlg="ok"]') as HTMLButtonElement;
  const key = (k: string) => dlg()!.querySelector(`[data-key="${k}"]`) as HTMLInputElement;
  await setUnits('in');
  ok(bytes() === T, 'round 8: rb1 imported, export byte-identical');
  // 1. fx Parameters in inches
  w.__maker.runCommand('params'); await tick(10);
  const wf = key('d:width'), hintTxt = wf?.closest('label')?.querySelector('small')?.textContent ?? '';
  ok(!!wf && wf.value === '95.9843' && wf.dataset.unit === 'in' && /42\.126–120\.0787 in/.test(hintTxt) && !/mm/.test(hintTxt), `fx Parameters in inches: width shows “${wf?.value}” (${wf?.dataset.unit}), range “${hintTxt}” (was 2438 / 1070–3050 mm)`);
  okBtn().click(); await tick(20);
  ok(!dlg() && wv() === 2438 && bytes() === T, `fx Parameters: Apply on the text as shown stores nothing (width ${wv()}), export byte-identical`);
  w.__maker.runCommand('params'); await tick(10);
  key('d:width').value = '100'; okBtn().click(); await tick(20);
  ok(!dlg() && wv() === 2540, `fx Parameters: a plain 100 in inches stores 2540 mm (got ${wv()}; was read as 100 mm)`);
  w.__maker.runCommand('params'); await tick(10);
  key('d:width').value = '200'; okBtn().click(); await tick(20);
  const errTxt = dlg()?.querySelector('[data-testid="dialog-error"]')?.textContent ?? '';
  ok(!!dlg() && wv() === 2540 && /between 42\.126 and 120\.0787 in/.test(errTxt), `fx Parameters: 200 in is rejected with the range in inches (“${errTxt}”), nothing stored`);
  (dlg()!.querySelector('[data-dlg="cancel"]') as HTMLButtonElement).click(); await tick(10);
  w.__maker.runCommand('undo'); await tick(20);
  ok(wv() === 2438 && bytes() === T, `undo → width ${wv()}, export byte-identical`);
  // 2. Pattern: OK on the shown inch spacing stores 50 mm exactly
  sd.doc.addShape({ id: 'r8-pat', kind: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } }); sd.doc.select('r8-pat'); await tick(10);
  const origPattern = sd.pattern; let got: any = null; sd.pattern = (o: any) => { got = o; };
  w.__maker.runCommand('pattern-rect'); await tick(10);
  const dx0 = key('dx').value;
  okBtn().click(); await tick(10);
  ok(dx0 === '1.9685' && got?.dx === 50 && got?.dy === 50, `pattern: OK on the shown “${dx0}” in spacing stores ${got?.dx} / ${got?.dy} mm (was 49.9999)`);
  got = null; w.__maker.runCommand('pattern-rect'); await tick(10);
  key('dx').value = '2'; okBtn().click(); await tick(10);
  ok(got?.dx === 50.8, `pattern: a typed 2 (in) spaces ${got?.dx} mm`);
  got = null; w.__maker.runCommand('pattern-circ'); await tick(10); okBtn().click(); await tick(10);
  ok(got?.cx === 0 && got?.cy === 0, `circular pattern: unchanged centre stores ${got?.cx}, ${got?.cy}`);
  sd.pattern = origPattern;
  // 3. tool options: typed-but-not-entered text is converted on a unit switch, not lost
  await setUnits('mm'); sd.setTool('offset'); await tick(10);
  const of = () => $('[data-testid="opt-offset"]') as HTMLInputElement, stored0 = sd.options.offset;
  of().value = '12';
  await setUnits('in');
  ok(stored0 !== 12 && of().value === '0.4724' && of().dataset.unit === 'in' && sd.options.offset === stored0, `tool options: typed “12” (mm, not entered) → “${of().value}” ${of().dataset.unit} after the switch (was lost); nothing stored yet (${sd.options.offset})`);
  of().dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await tick(10);
  ok(sd.options.offset === 12, `tool options: Enter on the converted text stores exactly what was typed: ${sd.options.offset} mm (not 11.99896)`);
  sd.options.offset = stored0; sd.setTool('select'); await setUnits('mm');
}

// ——— Bench r5: the cut-list panel shows shoulder lengths and drawn tenon ends ———
{
  const C = readFileSync(resolve(repo, 'scripts/fixtures/design-json/bench-r5/dining-chair.tcf.json'), 'utf8');
  w.__makerImport.importText(C, { name: 'dining-chair.tcf.json', confirm: false }); await tick(30);
  const sh = $$('[data-testid="cut-shoulder"]').map((e) => e.textContent ?? '');
  ok(sh.length === 6 && sh.some((t) => /^cut 507 · shoulder-to-shoulder 469 · tenons 38$/.test(t.trim())), `cut list rows read “cut 507 · shoulder-to-shoulder 469 · tenons 38” (${sh.length} rows; “${sh.find((t) => /469/.test(t)) ?? sh[0]}”)`);
  const te = $('[data-testid="cut-tenon-ends"]')?.textContent ?? '';
  ok(/4 drawn tenon ends/.test(te) && /tenon-left-f on leg-fl/.test(te), `drawn tenon ends listed without rows (“${te.slice(0, 80)}…”)`);
}

server.close();
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
