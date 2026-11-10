/** UI (jsdom): design notes + LOW CONFIDENCE shown prominently (Gauge r40 #16, ct4 item 7 of 28): piece.notes and tcf.notes → ext.notes in one Design notes list high in the panel, a banner at the top and a header badge for a LOW CONFIDENCE note, part notes incl. tcf.parts[id].notes in the inspector. */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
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
const d = w.document as Document, $ = (s: string) => d.querySelector(s) as HTMLElement, $$ = (s: string) => [...d.querySelectorAll(s)] as HTMLElement[];
const BASE = JSON.parse(readFileSync(resolve(repo, 'public/examples/dining-table-stone.tcf.json'), 'utf8'));
const load = async (o: any) => { w.__makerImport.importText(JSON.stringify(o), { name: 'notes.tcf.json', confirm: false }); await tick(30); };
const items = () => $$('[data-testid="design-notes"] li').map((l) => l.textContent ?? '');

// 1. no warning: both note sources listed once, no banner / badge
await load(BASE);
ok(items().length === 2 && items()[0] === BASE.piece.notes[0] && items()[1] === BASE.tcf.notes[0], `piece.notes + tcf.notes (→ ext.notes, never shown before) both listed: ${JSON.stringify(items().map((s) => s.slice(0, 30)))}`);
ok(!$('[data-testid="design-warning"]') && !$('[data-testid="low-confidence-badge"]'), 'no LOW CONFIDENCE: no banner, no badge');
{ const body = $('.pp-body'), secs = [...body.children].map((c) => c.className);
  ok(secs.indexOf('pp-notes') >= 0 && secs.indexOf('pp-notes') <= 2, `Design notes sit high in the panel (section ${secs.indexOf('pp-notes')} of ${secs.length}: ${secs.slice(0, 4).join(', ')})`); }

// 2. the r40 oak-stone case: LOW CONFIDENCE only in tcf.notes[1], under many piece notes (ct4: item 7 of 28)
const LOW = 'Image fit: LOW CONFIDENCE (piece type): the photo shows a legged table; the model was built from the brief only';
const o = structuredClone(BASE);
o.piece.notes = Array.from({ length: 27 }, (_, i) => `shop note ${i + 1}`);
o.tcf.notes = [o.tcf.notes[0], LOW, o.tcf.notes[0], `Image fit: ${LOW}`];
o.tcf.parts['leg-fl'].notes = ['LOW CONFIDENCE: leg section estimated from the photo'];
o.parts.find((p: any) => p.id === 'leg-fl').notes = ['rift-sawn stock'];
await load(o);
const ban = $('[data-testid="design-warning"]');
ok(!!ban && $('.pp-body').firstElementChild === ban && ban.getAttribute('role') === 'alert', 'LOW CONFIDENCE: a banner (role=alert) is the first thing in the panel');
ok(!!ban && ban.textContent!.includes(LOW) && /Low confidence/.test(ban.textContent!), `banner carries the note: “${ban?.textContent?.slice(0, 80)}…”`);
ok($('[data-testid="low-confidence-badge"]')?.textContent === 'LOW CONFIDENCE' && $('.pp-head').contains($('[data-testid="low-confidence-badge"]')), 'header badge LOW CONFIDENCE (seen even with the panel collapsed)');
ok(items().length === 28 && items().filter((s) => s === BASE.tcf.notes[0]).length === 1 && !items().some((s) => /low confidence/i.test(s)), `list: 27 + 1 notes, duplicate once, the banner's warning not repeated in it (Gauge r47 #9: it was shown 3×) (${items().length})`);
ok(ban?.querySelectorAll('p').length === 1 && ban.querySelector('p')!.textContent === LOW, 'banner: the warning and its “Image fit: …” copy said once');
($('.pp-head .pp-toggle') as HTMLElement).click(); await tick(20);
ok(!!$('[data-testid="low-confidence-badge"]') && !$('[data-testid="design-warning"]'), 'collapsed panel: the badge stays');
($('.pp-head .pp-toggle') as HTMLElement).click(); await tick(20);

// 2b. Gauge r47 #9 (the n-low / n-sw files): every image-fit note written twice, bare and “Image fit: ”-prefixed; STRUCTURAL
// WARNING in the banner, PIECE TYPE / SIZE / CONFLICT highlighted, tcf.imageFit.lowConfidence shown per part
{ const q = structuredClone(BASE);
  const fit = ['LOW CONFIDENCE (piece-type): photo reads as a console', 'STRUCTURAL WARNING (leg section, Seth to rule): 38 mm legs under stone', 'PIECE TYPE: dining-table from the brief', 'SIZE: 1830 × 915 from the brief', 'leg taper read from the photo'];
  q.piece.notes = ['shop note', ...fit, ...fit.map((n) => `Image fit: ${n}`)];
  q.tcf.notes = [...fit, `Image fit: ${fit[4]}`];
  q.tcf.imageFit = { lowConfidence: ['piece-type', 'leg-f', 'apron-front'] };
  q.parts.find((p: any) => p.id === 'leg-fl').id = 'leg-f-l'; q.tcf.parts['leg-f-l'] = q.tcf.parts['leg-fl']; delete q.tcf.parts['leg-fl'];
  q.tcf.parts['leg-br'].lowConfidence = true;
  for (const j of q.joints ?? []) for (const k of Object.keys(j)) if (j[k] === 'leg-fl') j[k] = 'leg-f-l';
  await load(q);
  const all = [...$$('[data-testid="design-notes"] li'), ...$$('[data-testid="design-warning"] p')].map((l) => l.textContent ?? '');
  ok(fit.every((n) => all.filter((s) => s.includes(n)).length === 1) && !all.some((s) => s.startsWith('Image fit:')), `each note shown once, never its “Image fit: ” copy (${all.length} lines)`);
  const ps = $$('[data-testid="design-warning"] p:not([data-testid])').map((p) => p.textContent);
  ok(ps.length === 2 && ps[0] === fit[0] && ps[1] === fit[1], `banner: LOW CONFIDENCE + STRUCTURAL WARNING (${JSON.stringify(ps)})`);
  const flags = $$('[data-testid="design-notes"] li.pp-note-flag').map((l) => l.textContent);
  ok(flags.length === 2 && flags[0] === fit[2] && flags[1] === fit[3], `PIECE TYPE and SIZE highlighted (${JSON.stringify(flags)})`);
  const lp = $('[data-testid="low-confidence-parts"]');
  ok(!!lp && lp.classList.contains('pp-note-warn') && /leg-f \(leg-f-l\)/.test(lp.textContent!) && /apron-front/.test(lp.textContent!) && /leg-br/.test(lp.textContent!) && !/piece-type/.test(lp.textContent!), `per-part low confidence listed: “${lp?.textContent}”`);
  const tree = $$('.pp-part.low-confidence').map((b) => b.dataset.part).sort();
  ok(JSON.stringify(tree) === JSON.stringify(['apron-front', 'leg-br', 'leg-f-l']), `parts tree marks them (${tree.join(', ')})`);
  $('[data-part="leg-f-l"]').click(); await tick(20);
  const c = (($('.props') ?? d.body).querySelector('dd[data-attr="confidence"]')) as HTMLElement | null;
  ok(!!c && /LOW CONFIDENCE/.test(c.textContent!) && /\(leg-f\)/.test(c.textContent!) && c.classList.contains('props-note-warn'), `inspector Confidence row: “${c?.textContent}”`);
  const sw = structuredClone(BASE); sw.tcf.notes = [fit[1]]; await load(sw);
  ok($('[data-testid="low-confidence-badge"]')?.textContent === 'WARNING' && /^⚠ Check this design/.test($('[data-testid="design-warning"] strong')?.textContent ?? ''), 'STRUCTURAL WARNING alone: banner + WARNING badge, not “low confidence”');
}
// 2c. Gauge r49 #9 (bsv2): low-confidence parts said only as "<part>: the render does not confirm this brief part" notes
// (no imageFit.lowConfidence, no LOW CONFIDENCE note) still raise the header badge and the banner; the "Wood tone: … confirm"
// note is highlighted like PIECE TYPE / SIZE
{ const q = structuredClone(BASE);
  const un = (id: string) => `${id}: the render does not confirm this brief part (silhouette precision 0); kept from the brief, check it`;
  const tone = 'Wood tone: the render is darker (#684c3a) than briefed Black walnut (#5c3a24); CAD shows the render tone, BOM keeps Black walnut — confirm a toned finish or a species change.';
  q.tcf.notes = [un('leg-fl'), `Image fit: ${un('leg-fl')}`, un('apron-front'), tone];
  await load(q);
  ok($('[data-testid="low-confidence-badge"]')?.textContent === 'LOW CONFIDENCE', `“does not confirm” parts alone: header badge LOW CONFIDENCE (${$('[data-testid="low-confidence-badge"]')?.textContent})`);
  const ban = $('[data-testid="design-warning"]');
  ok(!!ban && /Low confidence/.test(ban.querySelector('strong')?.textContent ?? '') && /^2 parts/.test(ban.querySelector('[data-testid="design-warning-lowparts"]')?.textContent ?? ''), `… and the banner (“${ban?.textContent?.slice(0, 90)}”)`);
  const lp = $('[data-testid="low-confidence-parts"]')?.textContent ?? '';
  ok(/leg-fl/.test(lp) && /apron-front/.test(lp), `… listed per part: “${lp.slice(0, 120)}”`);
  ok($$('[data-testid="design-notes"] li.pp-note-flag').some((l) => l.textContent === tone), 'Wood tone “confirm” note highlighted');
}
await load(o);

// 3. part notes: part.notes + tcf.parts[id].notes in the inspector
$('[data-part="leg-fl"]').click(); await tick(20);
const props = () => $('.props') ?? d.body;
const notes = [...props().querySelectorAll('dd[data-attr="notes"]')] as HTMLElement[];
ok(notes.length === 2 && notes[0].textContent === 'rift-sawn stock' && /leg section estimated/.test(notes[1].textContent!) && notes[1].classList.contains('props-note-warn'), `inspector Notes: part.notes + tcf part notes, warning highlighted (${notes.map((n) => n.textContent).join(' | ')})`);

server.close();
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
