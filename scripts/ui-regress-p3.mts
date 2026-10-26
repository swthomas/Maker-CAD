/** Regressions from the Phase 3 browser test (Oct 13, late): (1) New resets sketch, timeline, bodies, assembly and BOM
 * (even with a kernel reply still in flight) and Undo restores them; (2) the obvious Extrude (E, props button) adds a
 * timeline feature for the selected / newest profile as a New body when it doesn't touch the others; (3) range sliders
 * keep tracking a drag and their own arrow keys; (4) the clash check follows the exploded positions; (5) layout:
 * collapsible / docked panels and insets. jsdom + real kernel + real manifold. */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult, stepOf } from '../src/kernel/mesh';
import { COMMANDS } from '../src/ui/commands';
import { insetsFrom, insetFrame } from '../src/viewMath';
import { tipPosition } from '../src/ui/shell';
const byIdCmd = (id: string) => COMMANDS.find((c) => c.id === id);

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
let kernelDelay = 0;
w.__kernelEval = async (s: never, t: never) => { evals++; const r = meshResult(rc, evaluateTimeline(rc, s, t)); if (kernelDelay) await new Promise((res) => setTimeout(res, kernelDelay)); return r; };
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
const settle = async () => { await tick(80); for (let i = 0; i < 400 && /rebuilding|loading/.test($('.tl-info').textContent ?? ''); i++) await tick(10); await tick(5); };
const bodies = () => (M.kernelOut()?.bodies ?? []) as { id: string; name: string; volume: number; faces: number }[];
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


const asmP = () => $('[data-testid="assembly"]');
const status = () => asmP().querySelector('.asm-status')!.textContent ?? '';
const asm = () => S().doc.assembly;
const click = (sel: string) => ($(sel) as HTMLElement).click();
for (let i = 0; i < 300 && !w.__csgReadyFlag && !M.lastClashes; i++) await tick(10);


const canvas = $('.sketch-canvas');
const key = (el: Element, k: string, o: object = {}) => { const e = new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }); el.dispatchEvent(e); return e; };

// ——— #1 New resets everything, also with a kernel reply in flight; Undo restores ———
S().loadShapes([{ id: 'r', kind: 'rect', x: 0, y: 0, w: 100, h: 60 }]);
S().doc.select('r'); M.runCommand('f-extrude'); await fill({ depth: '19' }); await settle();
M.runCommand('f-fillet'); await fill({ radius: '3', edges: 'vertical' }); await settle();
S().doc.select(null as never); M.runCommand('f-hole'); await fill({}); await settle();
M.runCommand('asm-component'); await fill({ name: 'Plate' }); await settle();
ok(S().doc.timeline.features.length === 3 && bodies().length === 1 && asm().instances.length === 1, 'set-up: Extrude, Fillet, Hole, 1 body, 1 instance');
kernelDelay = 250;                                   // the next evaluation answers late…
($('[data-tl="params"]') as HTMLButtonElement).click(); await fill({ p: 't = 1' }); await tick(90); // …and is in flight now
$('[data-x="new"]').click();
await tick(500);                                    // the stale reply arrives after New
kernelDelay = 0;
ok(S().doc.timeline.features.length === 0 && S().state.shapes.length === 0 && asm().components.length === 0, 'New empties sketch, timeline and assembly');
ok(!M.kernelOut() && !$$('.tl-chip').length && $('#solid-count').textContent === '0', `a late kernel reply can’t resurrect the old bodies / chips (bodies ${M.kernelOut()?.bodies.length ?? 0}, chips ${$$('.tl-chip').length}, solids ${$('#solid-count').textContent})`);
ok(view.kernel === null || view.kernel.bodies.length === 0, '3D view cleared');
ok($$('[data-testid="bom"] tr').length === 2 && /Insert component instances/.test($('[data-testid="bom"]').textContent!), 'BOM emptied');
S().undo(); await settle();
ok(S().doc.timeline.features.length === 3 && bodies().length === 1 && asm().instances.length === 1 && $$('.tl-chip').length === 3, 'Undo brings the timeline, body and assembly back');
$('[data-x="new"]').click(); await settle();

// ——— #2 the obvious Extrude adds a timeline feature for the new profile ———
S().loadShapes([{ id: 'p1', kind: 'rect', x: 0, y: 0, w: 100, h: 60 }]);
S().doc.select('p1'); key(canvas, 'e'); await tick(0);
ok(!!dlg() && /New extrude/.test(dlg().textContent!) && !!dlg().querySelector('[data-key="op"]'), 'E opens the timeline Extrude dialog (Quick extrude moved to Shift+E)');
await fill({ depth: '10' }); await settle();
S().loadShapes([{ id: 'p2', kind: 'rect', x: 200, y: 0, w: 100, h: 20 }]); // loadShapes leaves nothing selected
M.runCommand('f-extrude'); await tick(0);
const prof = dlg().querySelector<HTMLSelectElement>('[data-key="profile"]')!, op = dlg().querySelector<HTMLSelectElement>('[data-key="op"]')!;
ok(prof.value === 'p2', `no selection → the newest unused profile (${prof.value}), not the old one`);
ok(op.value === 'new', `a profile clear of the existing body defaults to New body (${op.value}) — Join used to fuse it into “1 body”`);
await fill({ depth: '10' }); await settle();
ok(S().doc.timeline.features.length === 2 && bodies().length === 2, `the 100×20 shows up: 2 features, ${bodies().length} bodies`);
S().loadShapes([{ id: 'p3', kind: 'rect', x: 50, y: 10, w: 20, h: 20 }]); S().doc.select('p3'); S().refresh();
M.runCommand('f-extrude'); await tick(0);
ok(dlg().querySelector<HTMLSelectElement>('[data-key="op"]')!.value === 'join', 'a profile on top of a body defaults to Join');
(dlg().querySelector('[data-dlg="cancel"]') as HTMLButtonElement).click(); await tick(0);
S().refresh(); await tick(0);
const propsBtn = $('[data-testid="props-extrude"]') as HTMLButtonElement;
ok(propsBtn?.textContent === 'Extrude…', 'the props panel button is the timeline Extrude');
propsBtn.click(); await tick(0);
ok(!!dlg() && dlg().querySelector<HTMLSelectElement>('[data-key="profile"]')!.value === 'p3', 'props Extrude… opens the dialog for that shape');
(dlg().querySelector('[data-dlg="cancel"]') as HTMLButtonElement).click(); await tick(0);
ok(byIdCmd('extrude')?.label === 'Quick extrude' && byIdCmd('f-extrude')?.keys === 'E', 'command registry: E = Extrude, Quick extrude is Shift+E');

// ——— #3 sliders track a drag; arrow keys belong to the slider ———
M.runCommand('asm-component'); await fill({ body: bodies()[0].id, name: 'Base' }); await settle();
M.runCommand('asm-component'); await fill({ body: bodies()[1].id, name: 'Bar' }); await settle();
const barI = asm().instances[1];
click(`[data-inst="${barI.id}"] .asm-name`); await fill({ pos: '-200, 20, 10' }); await settle();
M.runCommand('asm-joint'); await fill({ name: 'Hinge', type: 'revolute', parent: asm().instances[0].id, child: barI.id, origin: '0, 20, 10', axis: 'Z', min: '-90', max: '90', value: '0' }); await settle();
const drive = $('[data-drive]') as HTMLInputElement;
drive.focus();
const seen: number[] = [];
for (const v of [5, 20, 45, 70, 90]) { drive.value = String(v); drive.dispatchEvent(new w.Event('input', { bubbles: true })); seen.push(asm().joints[0].value); }
ok(drive.isConnected && $('[data-drive]') === drive, 'the slider element survives the whole drag (it used to be rebuilt on every input)');
ok(seen.join() === '5,20,45,70,90' && drive.value === '90', `the joint tracks the drag (${seen.join(', ')})`);
ok(d.activeElement === drive, 'focus stays on the slider');
const leverBefore = ($('#lever') as HTMLInputElement).value;
const kd = key(drive, 'ArrowLeft');
ok(!kd.defaultPrevented && ($('#lever') as HTMLInputElement).value === leverBefore, 'ArrowLeft on a focused slider is left to the slider (no longer hijacked to drive the recliner lever)');
const kd2 = key(d.body, 'ArrowRight');
ok(kd2.defaultPrevented, 'page-level arrows still drive the lever');
drive.dispatchEvent(new w.Event('change', { bubbles: true })); await tick(0);
ok(asm().joints[0].value === 90, 'release commits');
const ex = $('[data-explode]') as HTMLInputElement;
for (const v of [0.2, 0.6, 1]) { ex.value = String(v); ex.dispatchEvent(new w.Event('input', { bubbles: true })); }
ok(ex.isConnected && asm().explode === 1, 'Explode slider also tracks');
ex.value = '0'; ex.dispatchEvent(new w.Event('input', { bubbles: true })); ex.dispatchEvent(new w.Event('change', { bubbles: true }));

// ——— #4 clash check follows the exploded positions ———
M.runCommand('asm-joint'); await tick(0); (dlg().querySelector('[data-dlg="cancel"]') as HTMLButtonElement).click();
drive.value = '0'; drive.dispatchEvent(new w.Event('input')); drive.dispatchEvent(new w.Event('change')); await tick(0);
click(`[data-inst="${barI.id}"] .asm-name`); await fill({ pos: '-200, 20, 5' }); await settle();   // sunk 5 mm into Base
ok(/Interference/.test(status()) && view.asm.clashing.size === 2, `assembled: clash (${status()})`);
const ex2 = $('[data-explode]') as HTMLInputElement;
ex2.value = '1.5'; ex2.dispatchEvent(new w.Event('input', { bubbles: true }));
ok(/No interference/.test(status()) && view.asm.clashing.size === 0 && !$$('.asm-row.clash').length, `exploded apart: no red, no banner (${status()})`);
ex2.value = '0'; ex2.dispatchEvent(new w.Event('input', { bubbles: true })); ex2.dispatchEvent(new w.Event('change', { bubbles: true }));
ok(/Interference/.test(status()), 'collapsed again: the clash is back');

// ——— #5 layout ———
const bomEl = $('[data-testid="bom"]');
ok(bomEl.parentElement?.dataset.section === 'bom' && !!bomEl.closest('[data-testid="dock"]'), 'the BOM is docked (its own section in the right-hand dock, no floating panel over the view)');
const jr = $('.asm-joint');
ok(!!jr.querySelector('.asm-jtop .asm-jname') && !!jr.querySelector('.asm-jtop [data-deljoint]') && !!jr.querySelector('.asm-jdrive [data-drive]'), 'joint row: name + ✕ on one line, drive slider on its own line');
ok(!jr.querySelector('[data-drive]')!.hasAttribute('data-tip'), 'no tooltip on the drive slider (it covered the track)');
const before = view.insetRefreshes;
click('[data-asm="toggle"]');
ok(asmP().classList.contains('collapsed') && view.insetRefreshes > before, 'Assembly panel collapses, and the 3D view re-frames around it');
click('[data-asm="toggle"]');
ok(typeof view.insetFn === 'function', 'the 3D view gets the covered-area provider for Fit / framing');
S().doc.select('p3'); S().refresh(); await tick(0);
($('[data-testid="props-fold"]') as HTMLButtonElement).click();
ok($('[data-testid="props-panel"]').classList.contains('collapsed'), 'Rectangle props panel collapses to its title');
S().doc.select('p1'); S().refresh(); await tick(0);
ok($('[data-testid="props-panel"]').classList.contains('collapsed'), 'and stays collapsed for the next selection');
$('[data-x="new"]').click(); await settle();
ok(asmP().classList.contains('collapsed') || asm().components.length === 0, 'empty assembly → panel collapsed to its header');
// tooltip never shows while a button is held
const tipT = $('[data-asm="toggle"]');
tipT.dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true, buttons: 1 })); await tick(700);
ok($('.tip').classList.contains('hidden'), 'no tooltip while dragging (mouse button held)');
tipT.dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true })); await tick(700);
const shown = !$('.tip').classList.contains('hidden');
w.dispatchEvent(new w.Event('pointerdown'));
ok(shown && $('.tip').classList.contains('hidden'), 'a tooltip disappears as soon as you press anything');
// pure layout maths
{
  const ins = insetsFrom(1000, 600, [{ x: 700, y: 100, w: 300, h: 400 }, { x: 0, y: 500, w: 1000, h: 100 }, { x: 10, y: 10, w: 40, h: 40 }]);
  ok(ins.right === 300 && ins.bottom === 100 && ins.left === 0 && ins.top === 0, `insetsFrom: side panel → right, band → bottom, tiny widget ignored (${JSON.stringify(ins)})`);
  const f = insetFrame(1000, 600, ins, 45);
  ok(Math.abs(f.aspect - 700 / 500) < 1e-9 && f.offX === 150 && f.offY === 50 && f.fov < 45, 'insetFrame: frames the free 700×500 area, centred via the view offset');
  const big = insetsFrom(1000, 600, [{ x: 0, y: 0, w: 900, h: 600 }]);
  ok(big.left + big.right <= 600, 'insets are capped so the view never vanishes');
  const t1 = tipPosition({ left: 100, top: 50, bottom: 80 }, { w: 120, h: 30 }, { w: 1000, h: 600 });
  const t2 = tipPosition({ left: 950, top: 560, bottom: 590 }, { w: 120, h: 30 }, { w: 1000, h: 600 });
  ok(t1.y === 86 && t1.x === 100 && t2.y < 560 && t2.x + 120 <= 996, 'tooltips: below the control, flipped above and clamped at the edges (never over it)');
}
console.log(`UI regress (phase 3 browser test): ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
