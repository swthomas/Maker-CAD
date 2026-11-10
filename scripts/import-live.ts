/**
 * End-to-end against the live site: boots Maker CAD (jsdom, real bundle) at
 * http://127.0.0.1:5173/?import=<live url>, with browser-like CORS on fetch and the real dev-server proxy as fallback.
 * Usage: npx tsx scripts/import-live.ts <url>   (needs :3000 for the file; :5173 only for the proxy fallback)
 */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { partsBox } from '../src/parts3d';
import type { PartDef } from '../src/importFormat/types';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const url = process.argv[2]; // a live export URL on :3000 (no default: fixtures and samples carry qa- ids, not real sessions)
if (!url) { console.error('usage: npx tsx scripts/import-live.ts <live export url>'); process.exit(2); }
const page = `http://127.0.0.1:5173/?import=${encodeURIComponent(url)}`;
const bundle = await esbuild.build({
  entryPoints: [resolve(repo, 'src/main.ts')], bundle: true, format: 'iife', write: false, loader: { '.css': 'empty' }, logLevel: 'error', external: ['node:*'],
  plugins: [{ name: 'stub-3d', setup(b) {
    b.onResolve({ filter: /\/extrudeView$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubExtrudeView.ts') }));
    b.onResolve({ filter: /\/manifoldLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubManifoldLoader.ts') }));
  } }],
});
const dom = new JSDOM('<!doctype html><div id="app"></div>', { pretendToBeVisual: true, runScripts: 'outside-only', url: page });
const w = dom.window as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const noop: any = new Proxy(function () {}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 40 }) : noop), apply: () => noop, set: () => true }); // eslint-disable-line @typescript-eslint/no-explicit-any
w.__manifoldWasm = readFileSync(resolve(repo, 'node_modules/manifold-3d/manifold.wasm'));
w.HTMLCanvasElement.prototype.getContext = () => noop;
w.ResizeObserver = class { cb: (x: unknown[]) => void; constructor(cb: (x: unknown[]) => void) { this.cb = cb; } observe() { this.cb([]); } };
w.structuredClone = structuredClone; w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder; w.Blob = Blob;
w.confirm = () => true;
const log: string[] = [];
w.fetch = async (u: string, init?: RequestInit) => {
  log.push(String(u));
  if (String(u).startsWith('/')) return fetch(`http://127.0.0.1:5173${u}`, init);
  const r = await fetch(u, init);
  if (new URL(u).origin !== new URL(page).origin && !r.headers.get('access-control-allow-origin')) throw new TypeError('Failed to fetch (CORS)');
  return r;
};
w.eval(bundle.outputFiles[0].text);
await w.__makerImport.ready;
for (let i = 0; i < 100 && !(w.__view as { parts: unknown[] }).parts.length; i++) await new Promise((r) => setTimeout(r, 10)); // the 3D handoff is its own task
const view = w.__view as { parts: PartDef[] };
const d = w.document as Document;
const parts = view.parts;
const b = parts.length ? partsBox(parts) : null;
const groups = [...d.querySelectorAll('.pp-tree details')].map((x) => `${(x as HTMLElement).dataset.group}:${x.querySelectorAll('.pp-part').length}`);
const result = {
  url, page, fetches: log, hint: d.querySelector('#hint')?.textContent, title: d.querySelector('.pp-title')?.textContent, parts: parts.length, groups,
  bbox: b ? { min: b.min.toArray().map((v) => +v.toFixed(2)), max: b.max.toArray().map((v) => +v.toFixed(2)), size: b.max.clone().sub(b.min).toArray().map((v) => +v.toFixed(2)) } : null,
  errors: [...d.querySelectorAll('[data-testid="import-errors"] li')].map((li) => li.textContent),
};
console.log(JSON.stringify(result, null, 2));
writeFileSync(join(mkdtempSync(join(tmpdir(), 'import-live-')), 'import-live.json'), JSON.stringify(result, null, 2));
process.exit(parts.length ? 0 : 1);
