/** Phase 6 UI (jsdom): sheet-metal panel and dialogs, plain-language refusals, flat toggle, bend-line DXF, undo, project
 * round-trip and the fabrication zip manifest. */
import { serializeProject, parseProject } from '../src/project';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
const parts = () => S().doc.sheetMetal as any[];
const panel = () => $('[data-testid="sheetmetal"]');
const smClick = async (k: string, part?: string) => { (panel().querySelector(`[data-sm="${k}"]${part ? `[data-part="${part}"]` : ''}`) as HTMLElement).click(); await tick(0); };

ok(M.palette && ['sm-new', 'sm-rules', 'sm-flange', 'sm-bend', 'sm-flat', 'sm-dxf'].every((id) => $(`[data-action="${id}"]`)), 'Sheet metal ribbon group has its commands');
ok(!!panel(), 'the sheet-metal panel sits in the 3D view');

// new part: 11ga default, 200 × 100, two holes
M.runCommand('sm-new'); await tick(0);
ok((dlg().querySelector('[data-key="preset"]') as HTMLSelectElement).value === 'steel-11ga', 'new part defaults to 11 ga steel');
const presets = [...(dlg().querySelector('[data-key="preset"]') as HTMLSelectElement).options].map((o) => o.value);
ok(['scs-a36-250', 'scs-a36-313', 'steel-11ga', 'steel-16ga', 'al-125', 'custom'].every((p) => presets.includes(p)), `stock presets: ${presets.join(', ')}`);
await fill({ name: 'Channel', width: '200', height: '100', holes: '25, 50, 8; 175, 50, 8' }); await tick(20);
ok(parts().length === 1 && parts()[0].holes.length === 2 && parts()[0].rules.preset === 'steel-11ga', 'part created with 2 holes');
ok(M.smBodies().length === 1 && M.smBodies()[0].id.startsWith('sm:'), 'its body is shown in the 3D view');
const pid = parts()[0].id;

// flange with a too-tight radius → refused, plain message, dialog stays open
await smClick('rules', pid); await fill({ preset: 'custom' }, false); await tick(0);
await fill({ radius: '0.3' }); await tick(10);
ok(parts()[0].rules.radius === 0.3 || !!dlg(), `custom rules dialog (radius ${parts()[0].rules.radius}, dialog ${dlg() ? 'open: ' + dlg().textContent!.slice(0, 200) : 'closed'})`);
if (dlg()) (dlg().querySelector('[data-dlg="cancel"]') as HTMLButtonElement)?.click();
await tick(0);
const tightAccepted = parts()[0].rules.radius === 0.3;
await smClick('flange', pid); await fill({ edge: 'top', angle: '90', length: '25' }); await tick(10);
const txt = dlg()?.textContent ?? '';
ok(tightAccepted && (!!dlg() && /too tight/.test(txt) && /minimum is/.test(txt) && parts()[0].flanges.length === 0), `a bend tighter than the material minimum is refused in plain words: “${(txt.match(/A [\d.]+ mm inside bend radius is too tight.*?or more\./) ?? [''])[0]}”`);
if (dlg()) (dlg().querySelector('[data-dlg="cancel"]') as HTMLButtonElement)?.click();
await tick(0);
await smClick('rules', pid); await fill({ preset: 'steel-11ga' }); await tick(10);
ok(parts()[0].rules.preset === 'steel-11ga' && parts()[0].rules.radius > 1.5, 'back to the 11 ga preset');

// flanges top + bottom, 90° × 25 up
await smClick('flange', pid); await fill({ edge: 'top', angle: '90', length: '25', dir: 'up' }); await tick(10);
M.runCommand('sm-flange'); await tick(0); await fill({ edge: 'bottom', angle: '90', length: '25', dir: 'up' }); await tick(10);
ok(parts()[0].flanges.length === 2, 'two flanges added (panel button + ribbon command)');
const flatTxt = panel().querySelector('[data-sm-flat]')?.textContent ?? '';
ok(/Flat 200 × 140\.14 mm · 2 bends/.test(flatTxt) && /B1 UP 90°/.test(flatTxt), `panel shows the flat size and bends: “${flatTxt}”`);
const body = M.smBodies()[0];
ok(Math.abs(body.bbox[5] - body.bbox[2] - 25) < 1e-3, 'folded body is 25 mm tall');

// refusals in the dialogs
await smClick('flange', pid); await tick(0);
const edges = [...(dlg().querySelector('[data-key="edge"]') as HTMLSelectElement).options].map((o) => o.value);
ok(!edges.includes('top') && !edges.includes('bottom'), `only free edges offered (${edges.join(', ')})`);
await fill({ length: '5' }); await tick(10);
ok(!!dlg() && /too short/.test(dlg().textContent ?? '') && parts()[0].flanges.length === 2, 'a too-short flange is refused');
(dlg().querySelector('[data-dlg="cancel"]') as HTMLButtonElement).click(); await tick(0);
await smClick('bend', pid); await fill({ axis: 'Y', at: '100' }); await tick(10);
ok(!!dlg() && /across the bend/.test(dlg().textContent ?? ''), 'a bend crossing the flanges is refused');
(dlg().querySelector('[data-dlg="cancel"]') as HTMLButtonElement).click(); await tick(0);

// flat pattern toggle
await smClick('flat'); await tick(0);
ok(M.smFlat() && Math.abs(M.smBodies()[0].bbox[5] - M.smBodies()[0].bbox[2] - 3.023) < 1e-6, 'Flat pattern shows the unfolded part');
M.runCommand('sm-flat'); await tick(0);
ok(!M.smFlat(), 'and back to folded');

// DXF
await smClick('dxf', pid); await tick(0);
let dl = downloads.at(-1);
const dxf = await dl.text();
ok(/channel-flat\.dxf$/.test(dl.name) && /\nBEND\n/.test(dxf) && /\nCUT\n/.test(dxf) && /B2 UP 90%%d/.test(dxf), `flat DXF with CUT + BEND layers (${dl.name})`);

// undo / redo
M.runCommand('undo'); await tick(10);
ok(parts()[0].flanges.length === 1, 'Undo removes the last flange');
M.runCommand('redo'); await tick(10);
ok(parts()[0].flanges.length === 2, 'Redo re-adds it');

// project round-trip
const pj = parseProject(serializeProject(S().state, { units: 'mm', depthMm: 18, extrudeOp: 'new', recliner: { visible: false, leverDeg: 0 } }));
ok(pj.file.version === 8 && pj.doc.sheetMetal?.[0].flanges.length === 2 && pj.doc.sheetMetal[0].holes.length === 2, 'sheet-metal parts save with the project (v8)');

// fab zip
if (M.recliner?.visible) M.runCommand('recliner');
click('[data-x="fab"]'); await tick(50);
dl = downloads.at(-1);
ok(/fab\.zip$/.test(dl.name ?? ''), `fabrication zip exported (${dl.name}) · ${status().slice(0, 160)}`);
const dir = mkdtempSync(join(tmpdir(), 'smfab-'));
writeFileSync(join(dir, 'f.zip'), Buffer.from(await dl.arrayBuffer()));
const list = execFileSync('unzip', ['-Z1', join(dir, 'f.zip')]).toString();
const man = execFileSync('unzip', ['-p', join(dir, 'f.zip'), list.split('\n').find((l) => l.endsWith('manifest.csv'))!]).toString();
ok(/\.dxf/.test(list) && /,bends,bend_details/.test(man.split('\n')[0]) && /channel/i.test(man) && /,2,/.test(man) && /UP 90/.test(man), `zip has the flat DXF and the manifest lists 2 bends + directions`);

// delete part
await smClick('del', pid); await tick(10);
ok(parts().length === 0 && M.smBodies().length === 0, 'delete the part');
M.runCommand('undo'); await tick(10);
ok(parts().length === 1, 'Undo restores it');

console.log(`ui-sheetmetal: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
