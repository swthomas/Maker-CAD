/** UI (jsdom): ?import=<url> on load over a restored document (Gauge r47 H): the address bar never names a piece the view
 * isn't showing. Declined → the old document stays and ?import= is gone at once; a restored document with no unsaved
 * changes (it was just imported) is replaced without asking; one with edits asks. */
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
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (c) passes++; else fails++; };
/** a fresh page at url with this tab's storage; confirm answers `answer` and is counted */
async function page(url: string, store: Record<string, string>, answer: boolean) {
  const dom = new JSDOM('<!doctype html><div id="app"></div>', { pretendToBeVisual: true, runScripts: 'outside-only', url: `http://127.0.0.1:${port}${url}` });
  const w = dom.window as any;
  for (const [k, v] of Object.entries(store)) w.sessionStorage.setItem(k, v);
  w.__manifoldWasm = manifoldWasm;
  w.HTMLCanvasElement.prototype.getContext = () => noop;
  w.HTMLElement.prototype.getBoundingClientRect = function () { return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0 }; };
  w.ResizeObserver = class { cb: any; constructor(cb: any) { this.cb = cb; } observe() { this.cb([]); } };
  w.HTMLCanvasElement.prototype.setPointerCapture = () => {};
  w.PointerEvent = class extends w.MouseEvent { pointerId = 1; };
  w.structuredClone = structuredClone; w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder; w.Blob = Blob;
  w.fetch = (u: string, i: any) => fetch(new URL(u, w.location.href).href, i);
  const asked: string[] = [];
  /** the import's confirm is asked while the page is still on its ?import= URL: record what the address bar said */
  w.confirm = (m: string) => { asked.push(`${m}|${w.location.search}`); return answer; };
  w.eval(bundle.outputFiles[0].text);
  for (let i = 0; i < 500 && w.__view.bodies === null; i++) await tick(10);
  await w.__makerImport.ready; await tick(30);
  const st = () => w.__maker.sketch().state;
  const save = async () => { await tick(500); const o: Record<string, string> = {}; for (let i = 0; i < w.sessionStorage.length; i++) { const k = w.sessionStorage.key(i); o[k] = w.sessionStorage.getItem(k); } return o; };
  return { w, asked, st, save, title: () => st().piece?.meta.title as string | undefined, close: () => w.close() };
}
const A = '/examples/stone-table-extrusion.json', B = '/examples/dining-table-stone.tcf.json';

// 1. import A in a fresh tab: no question, the address bar loses ?import= once it is in
const p1 = await page(`/?import=${A}`, {}, true);
const tA = p1.title();
ok(!!tA && p1.asked.length === 0 && !p1.w.location.search.includes('import'), `fresh tab: A imported without asking, ?import= dropped (“${tA}”, url ${p1.w.location.pathname + p1.w.location.search})`);
const s1 = await p1.save(); p1.close();
ok(Object.values(s1).some((v) => v === '1'), 'the autosave records that A has no unsaved changes');

// 2. same tab navigates to ?import=B, A untouched: replaced without asking (nothing would be lost)
const p2 = await page(`/?import=${B}&view=front`, s1, false);
const tB = p2.title();
ok(tB && tB !== tA && p2.asked.length === 0, `restored A had no unsaved changes: B replaces it without asking (“${tB}”, ${p2.asked.length} question(s))`);
ok(p2.w.location.search === '?view=front', `the address bar: ?import= dropped, other parameters kept (${p2.w.location.search})`);
p2.close();

// 3. A edited, then ?import=B declined: A stays and the address bar no longer names B
const p3a = await page('/', s1, true);
const parts = p3a.st().parts; p3a.w.__maker.sketch().updatePart({ ...parts[0], transform: { ...parts[0].transform, position: { ...parts[0].transform.position, x: parts[0].transform.position.x + 25 } } });
const s3 = await p3a.save(); p3a.close();
ok(Object.values(s3).every((v) => v !== '1'), 'after an edit the autosave records unsaved changes');
const p3 = await page(`/?import=${B}`, s3, false);
ok(p3.asked.length === 1 && p3.asked[0].includes('?import='), `edited A: asked once before replacing (${p3.asked.length})`);
ok(p3.title() === tA && !p3.w.location.search.includes('import'), `declined: the view keeps A and the URL no longer names B (“${p3.title()}”, url “${p3.w.location.search}”)`);
ok(!!p3.w.document.querySelector('[data-testid="import-pending"]'), 'declined: the panel still offers Replace / Import beside');
p3.close();

// 4. edited A, accepted: B, URL clean
const p4 = await page(`/?import=${B}`, s3, true);
ok(p4.asked.length === 1 && p4.title() === tB && !p4.w.location.search.includes('import'), `accepted: B shown, ?import= dropped (“${p4.title()}”)`);
p4.close();

server.close();
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
