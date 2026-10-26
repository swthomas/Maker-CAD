/** UI smoke for the paneled variant: boots the app at ?model=paneled (3D view stubbed) and checks the picker + chair parts. */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bundle = await esbuild.build({
  entryPoints: [resolve(repo, 'src/main.ts')], bundle: true, format: 'iife', write: false, loader: { '.css': 'empty' }, logLevel: 'error', external: ['node:*'],
  plugins: [{ name: 'stub-3d', setup(b) {
    b.onResolve({ filter: /\/extrudeView$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubExtrudeView.ts') }));
    b.onResolve({ filter: /\/manifoldLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubManifoldLoader.ts') }));
  } }],
});
const fail = (m) => { console.error(`UI paneled FAIL: ${m}`); process.exit(1); };
for (const [url, want] of [['http://localhost/?model=paneled', 'paneled'], ['http://localhost/', 'rev7']]) {
  const dom = new JSDOM('<!doctype html><div id="app"></div>', { pretendToBeVisual: true, runScripts: 'outside-only', url });
  const w = dom.window;
  w.__manifoldWasm = readFileSync(resolve(repo, 'node_modules/manifold-3d/manifold.wasm'));
  const noop = new Proxy(function () {}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 40 }) : noop), apply: () => noop, set: () => true });
  w.HTMLCanvasElement.prototype.getContext = () => noop;
  w.HTMLElement.prototype.getBoundingClientRect = function () { return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0 }; };
  w.ResizeObserver = class { constructor(cb) { this.cb = cb; } observe() { this.cb([]); } };
  w.structuredClone = structuredClone; w.TextEncoder = TextEncoder; w.Blob = Blob;
  w.eval(bundle.outputFiles[0].text);
  await new Promise((r) => setTimeout(r, 50));
  const sel = w.document.querySelector('#chair-model');
  if (!sel) fail('no model picker');
  if (sel.value !== want) fail(`picker shows ${sel.value} at ${url}`);
  const ids = (w.__view?.chair ?? []).map((p) => p.id);
  const stone = ids.includes('side-stone-r'), cells = ids.some((i) => /-c\d+-\d+$/.test(i));
  if (want === 'paneled' && (!stone || !ids.includes('lever-knob-p') || ids.includes('lever-knob') || cells)) fail(`paneled chair parts wrong (stone ${stone}, cells ${cells}, ${ids.length} parts)`);
  if (want === 'rev7' && (stone || !ids.includes('lever-knob'))) fail('rev 7 chair shows paneled parts');
  console.log(`UI paneled: ${url} → picker "${sel.value}", ${ids.length} chair parts${want === 'paneled' ? ' (slate screens, stub knob, no collision cells)' : ' (rev 7)'}`);
}
console.log('UI paneled: all passed');
