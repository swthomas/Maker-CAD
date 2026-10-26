/** Phase 5 UI (jsdom + real kernel): the Drawing workspace — sheets, sizes, scales, title block, standard and section
 * views projected from the B-rep, linear / radial / diameter / angle dimensions, hole callouts, notes, drag / select /
 * delete / undo, the assembly sheet with its BOM table, PDF + DXF export — plus the Phase 4 fixes (ViewCube back faces,
 * tooltips beside panels, materials saved in the project). */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult, stepOf } from '../src/kernel/mesh';
import { projectViews } from '../src/drawing/projectKernel';
import { toSheet, dimText } from '../src/drawing/sheet';
import { SHEET_MM } from '../src/drawing/types';
import { tipPosition } from '../src/ui/shell';
import { addComponent, addInstance, updateInstance } from '../src/assembly/ops';
import { emptyAssembly } from '../src/assembly/types';
import { serializeProject, parseProject } from '../src/project';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
const settle = async () => { await tick(80); for (let i = 0; i < 400 && /rebuilding|loading/.test($('.tl-info').textContent ?? ''); i++) await tick(10); await tick(5); };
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
const D = () => M.dwg, doc = () => S().doc.drawing, sheet = () => doc().sheets.find((s: any) => s.id === doc().active) ?? doc().sheets[0];
const ws = () => $('[data-testid="drawing"]'), paper = () => $('[data-testid="dwg-paper"]');
const dclick = async (k: string) => { click(`[data-dwg="${k}"]`); await tick(0); };
const ready = async () => { for (let i = 0; i < 5; i++) { await tick(5); await D().ready; } await tick(5); };
const select = async (k: string, v: string) => { const el = $(`[data-dwg="${k}"]`) as HTMLSelectElement; el.value = v; el.dispatchEvent(new w.Event('change', { bubbles: true })); await tick(0); await ready(); };
/** Sheet mm → client px (the paper is 800×600 in jsdom; the SVG is letter-boxed, xMidYMid meet). */
const screen = (p: number[]) => { const [W, H] = SHEET_MM[sheet().size as 'A3'], k = Math.min(800 / W, 600 / H), ox = (800 - W * k) / 2, oy = (600 - H * k) / 2; return [ox + p[0] * k, oy + (H - p[1]) * k]; };
const ptr = (type: string, p: number[]) => paper().dispatchEvent(new w.PointerEvent(type, { clientX: screen(p)[0], clientY: screen(p)[1], bubbles: true, button: 0 }));
const press = async (p: number[]) => { ptr('pointerdown', p); ptr('pointerup', p); await tick(0); await ready(); };
const viewOf = (kind: string) => sheet().views.find((v: any) => v.kind === kind);
const sheetPt = (kind: string, local: number[]) => { const v = viewOf(kind); return toSheet(sheet(), v, D().proj[v.id], local as [number, number]); };
const status = () => $('.dwg-status').textContent ?? '';

// ——— Phase 4 fixes ———
{
  const s = Math.SQRT1_2;
  M.viewCube.update({ x: s, y: 0, z: 0, w: s }); // looking up from below
  const face = (v: string) => $(`.vc-face[data-view="${v}"]`);
  ok(!face('bottom').classList.contains('vc-back') && face('bottom').tabIndex === 0, 'ViewCube from below: BOTTOM faces the viewer and takes clicks');
  ok(['right', 'left', 'top', 'front', 'back'].every((f) => face(f).classList.contains('vc-back')), 'ViewCube from below: the side / top faces are marked back-facing (pointer-events: none), so RIGHT can no longer swallow BOTTOM’s clicks');
  M.viewCube.update({ x: 0, y: 0, z: 0, w: 1 });
  ok(!face('front').classList.contains('vc-back') && face('bottom').classList.contains('vc-back'), 'front view: only FRONT takes clicks');
  const panel = { left: 700, right: 1000, top: 150, bottom: 600 };
  const t = tipPosition({ left: 720, top: 300, bottom: 320 }, { w: 200, h: 40 }, { w: 1000, h: 700 }, panel);
  ok(t.x + 200 <= panel.left && t.y === 300, `a tooltip for an Inspect-panel control sits beside the panel, not over it (${JSON.stringify(t)})`);
  const t2 = tipPosition({ left: 20, top: 300, bottom: 320 }, { w: 200, h: 40 }, { w: 1000, h: 700 }, { left: 8, right: 308, top: 200, bottom: 500 });
  ok(t2.x >= 308, 'a left-hand panel (Assembly) puts it on the right');
}

// model: plate 100×60×20 with a Ø10 through hole, and a Ø20×30 peg body
S().loadShapes([{ id: 'blk', kind: 'rect', x: 0, y: 0, w: 100, h: 60 }, { id: 'hole', kind: 'circle', cx: 50, cy: 30, r: 5 }, { id: 'peg', kind: 'circle', cx: 200, cy: 30, r: 10 }]);
S().doc.select('blk'); S().doc.select('hole', true); M.runCommand('f-extrude'); await fill({ depth: '20' }); await settle();
S().doc.select('peg'); M.runCommand('f-extrude'); await fill({ depth: '30', op: 'new' }); await settle();
const kb = M.kernelOut().bodies;
ok(kb.length === 2 && Math.abs(kb[0].volume - (120000 - Math.PI * 25 * 20)) < 1, `plate with a hole + peg (${kb.map((b: any) => `${b.name} ${b.volume.toFixed(0)}`).join(', ')})`);
const plate = kb[0];

// ——— materials saved with the project ———
S().doc.setMaterial(plate.id, 'white-oak'); S().refresh();
const proj1 = parseProject(serializeProject(S().state, { units: 'mm', depthMm: 18, extrudeOp: 'new', recliner: { visible: false, leverDeg: 0 } }));
ok(proj1.doc.materials?.[plate.id] === 'white-oak' && proj1.file.version === 8, 'Mass-properties material survives a project save / open (v8)');
M.runCommand('undo'); await tick(0);
ok(!S().doc.materials[plate.id], 'Undo reverts a material change');
M.runCommand('redo'); await tick(0);
ok(S().doc.materials[plate.id] === 'white-oak', 'Redo re-applies it');

// ——— drawing workspace ———
ok(ws().hidden, 'the drawing workspace starts hidden');
M.runCommand('dwg-open'); await ready();
ok(!ws().hidden && !!$('[data-testid="dwg-empty"]'), 'Drawing → Drawing workspace opens with an empty state');
ok(($('[data-dwg="pdf"]') as HTMLButtonElement).disabled && ($('.dwg-side [data-tool="linear"]') as HTMLButtonElement).disabled, 'export and tools are disabled without a sheet');
await dclick('new-part');
await fill({ body: plate.id, name: '', size: 'Tabloid', views: true }); await ready();
ok(doc().sheets.length === 1 && sheet().views.length === 4 && sheet().size === 'Tabloid', `part sheet with front / top / right / iso (${sheet().views.map((v: any) => v.kind)})`);
ok(sheet().title.company === 'Thomas Custom Furniture Co.' && sheet().title.part === plate.name && sheet().title.material === 'White oak' && sheet().title.rev === 'A' && /^\d{4}-\d\d-\d\d$/.test(sheet().title.date), `title block filled: company, part “${sheet().title.part}”, material ${sheet().title.material}, rev, date ${sheet().title.date}`);
const svgText = () => paper().querySelector('svg')?.textContent ?? '';
ok(/THOMAS CUSTOM FURNITURE CO\./.test(svgText()) && svgText().includes(plate.name) && svgText().includes('White oak') && /1:1|1:2|2:1/.test(svgText()), 'the sheet SVG shows the title block with company, part, material and scale');
ok(paper().querySelectorAll('.l-hidden').length > 0 && paper().querySelectorAll('.l-visible').length > 0, 'views are drawn from the B-rep projection, hidden lines on their own (dashed) layer');
ok(paper().querySelector('.l-hidden')!.getAttribute('stroke-dasharray') != null, 'hidden lines are dashed');
const calls0 = drawingCalls;
D().refresh(); await ready();
ok(drawingCalls === calls0, 'a re-render with the same model uses the cached projection');

await select('size', 'A3');
ok(sheet().size === 'A3' && /A3/.test(svgText()), 'size → A3 re-lays the sheet');
await select('scale', '0.5');
ok(sheet().scale === 0.5 && svgText().includes('1:2'), 'scale → 1:2 (title block follows)');
await select('scale', 'auto');
ok(sheet().scale >= 1, `Auto picks the largest standard scale that fits (${sheet().scale})`);

// title block edit
await dclick('title'); await fill({ rev: 'B', drawnBy: 'ST', number: 'TCF-1001' }); await ready();
ok(sheet().title.rev === 'B' && svgText().includes('TCF-1001') && svgText().includes('ST'), 'title block dialog edits rev / drawn by / number');

// section
await dclick('section'); await fill({ axis: 'Y', offset: '' }); await ready();
const sec = viewOf('section');
ok(sec && sec.section.label === 'A' && Math.abs(sec.section.offset - 30) < 1e-6, `Section A-A through the middle (Y = ${sec?.section.offset})`);
ok(paper().querySelectorAll('.l-hatch').length > 0 && svgText().includes('SECTION A-A'), 'the cut faces are hatched and the view is labelled');
const prS = D().proj[sec.id];
ok(prS.hatch.length >= 2, `the hole splits the cut face into ${prS.hatch.length} hatched areas`);

// ——— dimensions ———
const topV = viewOf('top'), prT = D().proj[topV.id], [bx0, by0, bx1, by1] = prT.box;
click('.dwg-side [data-tool="linear"]');
ok($('.dwg-side [data-tool="linear"]').getAttribute('aria-pressed') === 'true' && /two points/.test(status()), 'Linear tool armed with instructions');
await press(sheetPt('top', [bx0, by0])); await press(sheetPt('top', [bx1, by0]));
const below = sheetPt('top', [(bx0 + bx1) / 2, by0]); await press([below[0], below[1] - 12]);
let dim = sheet().dims.at(-1);
ok(dim?.type === 'linear' && dim.dir === 'h' && dimText(dim) === '100' && dim.offset < 0, `linear: two corners + placement → horizontal 100 below the view (${dim && dimText(dim)}, offset ${dim?.offset.toFixed(1)})`);
await press(sheetPt('top', [bx1, by0])); await press(sheetPt('top', [bx1, by1]));
const right = sheetPt('top', [bx1, (by0 + by1) / 2]); await press([right[0] + 10, right[1]]);
dim = sheet().dims.at(-1);
ok(dim?.dir === 'v' && dimText(dim) === '60', `vertical 60 (${dim && dimText(dim)})`);
const hc = prT.circles.find((c: any) => Math.abs(c.r - 5) < 1e-6)!;
click('.dwg-side [data-tool="diameter"]');
await press(sheetPt('top', [hc.c[0] + hc.r, hc.c[1]])); await press(sheetPt('top', [hc.c[0] + 25, hc.c[1] + 25]));
dim = sheet().dims.at(-1);
ok(dim?.type === 'radial' && dim.diameter && dimText(dim) === 'Ø10', `diameter on the hole (${dim && dimText(dim)})`);
click('.dwg-side [data-tool="radial"]');
await press(sheetPt('top', [hc.c[0] - hc.r, hc.c[1]])); await press(sheetPt('top', [hc.c[0] - 25, hc.c[1] - 20]));
ok(dimText(sheet().dims.at(-1)) === 'R5', 'radius');
click('.dwg-side [data-tool="hole"]');
await press(sheetPt('top', [hc.c[0], hc.c[1] + hc.r])); await press(sheetPt('top', [hc.c[0] + 10, hc.c[1] + 40]));
dim = sheet().dims.at(-1);
ok(dim?.type === 'hole' && dim.text === 'Ø10' && svgText().includes('Ø10'), `hole callout (${dim?.text})`);
click('.dwg-side [data-tool="angle"]');
await press(sheetPt('top', [(bx0 + bx1) / 2, by0])); await press(sheetPt('top', [bx0, (by0 + by1) / 2]));
const corner = sheetPt('top', [bx0, by0]); await press([corner[0] + 8, corner[1] + 8]);
dim = sheet().dims.at(-1);
ok(dim?.type === 'angle' && dimText(dim) === '90°', `angle between two edges (${dim && dimText(dim)})`);
click('.dwg-side [data-tool="linear"]');
await press(sheetPt('top', [bx0 + 30, by0 + 30]));
ok(/No point there/.test(status()) && sheet().dims.length === 6, 'a click away from any vertex says so and adds nothing');
d.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); ws().dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await tick(0);
click('.dwg-side [data-tool="note"]');
ptr('pointerdown', [40, 60]); ptr('pointerup', [40, 60]); await tick(0);
await fill({ text: 'BREAK ALL SHARP EDGES\\nFINISH: OIL' }); await ready();
dim = sheet().dims.at(-1);
ok(dim?.type === 'note' && dim.text === 'BREAK ALL SHARP EDGES\nFINISH: OIL' && svgText().includes('FINISH: OIL'), 'note with two lines');
ok(sheet().dims.length === 7, `${sheet().dims.length} annotations`);

// ——— select, drag, delete, undo ———
click('.dwg-side [data-tool="select"]');
const topBefore = { ...viewOf('top') }, d0 = sheet().dims[0];
const inView = sheetPt('top', [bx0 + 15, by1 - 8]);
ptr('pointerdown', inView); ptr('pointermove', [inView[0] + 20, inView[1] + 5]); ptr('pointerup', [inView[0] + 20, inView[1] + 5]); await tick(0); await ready();
ok(Math.abs(viewOf('top').x - topBefore.x - 20) < 1e-6 && Math.abs(viewOf('top').y - topBefore.y - 5) < 1e-6, 'drag a view to move it');
ok(JSON.stringify(sheet().dims[0]) === JSON.stringify(d0), 'its dimensions are view-local, so they follow without changing');
M.runCommand('undo'); await tick(0); await ready();
ok(Math.abs(viewOf('top').x - topBefore.x) < 1e-6, 'one Undo puts the view back (the drag is a single step)');
const anc = (() => { const v = viewOf('top'), pr = D().proj[v.id]; const h = sheet().dims.find((x: any) => x.type === 'hole'); return toSheet(sheet(), v, pr, h.at); })();
ptr('pointerdown', anc); ptr('pointerup', anc); await tick(0);
ok(!($('[data-dwg="delete-dim"]') as HTMLButtonElement).disabled && !!paper().querySelector('.dwg-sel'), 'clicking an annotation selects it (highlighted)');
ws().dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); await tick(0); await ready();
ok(!sheet().dims.some((x: any) => x.type === 'hole') && sheet().dims.length === 6, 'Delete removes the selected annotation');
M.runCommand('undo'); await tick(0); await ready();
ok(sheet().dims.some((x: any) => x.type === 'hole'), 'Undo restores it');

// ——— assembly sheet with BOM ———
let asm = emptyAssembly();
let r1 = addComponent(asm, plate.id, 'Plate'); asm = r1.asm;
asm = { ...asm, components: asm.components.map((c) => ({ ...c, partNo: 'TCF-100', material: 'White oak' })) };
let r2 = addComponent(asm, kb[1].id, 'Peg'); asm = { ...r2.asm, components: r2.asm.components.map((c) => (c.id === r2.component.id ? { ...c, partNo: 'TCF-200', material: 'Black walnut' } : c)) };
asm = addInstance(asm, r1.component.id).asm;
const pi = addInstance(asm, r2.component.id, [-150, 0, 20]); asm = pi.asm;
const pi2 = addInstance(asm, r2.component.id, [-120, 0, 20]); asm = updateInstance(pi2.asm, pi2.instance.id, { rot: [0, 0, 90] });
S().doc.setAssembly(asm); S().refresh(); await settle(); await ready();
await dclick('new-asm'); await fill({ name: 'Plate assembly', size: 'A3', views: true }); await ready();
ok(doc().sheets.length === 2 && sheet().kind === 'assembly' && !!sheet().bom, 'assembly sheet (BOM on)');
ok(svgText().includes('ITEM') && svgText().includes('TCF-200') && svgText().includes('Black walnut') && /PegTCF|Peg/.test(svgText()), 'the BOM table is on the sheet (item, part no., name, qty, material)');
ok(($('[data-dwg="bom"]') as HTMLInputElement).checked, 'BOM checkbox reflects it');
const fr = D().proj[viewOf('front').id];
ok(fr && fr.box[2] - fr.box[0] > 100, `the posed instances project together (front width ${(fr.box[2] - fr.box[0]).toFixed(1)} mm)`);
ok(svgText().includes('2 / 2') || svgText().includes('2/2'), 'sheet numbering 2 / 2');

// ——— Phase 4 fix: the popped BOM is its own floating window ———
{
  const A = M.asmPanel; A.toggleBom(true); A.popBom(true); await tick(0);
  const b = $('.bom-panel');
  ok(b.classList.contains('popped') && !A.el.contains(b) && parseFloat(b.style.left) >= 8, `popped BOM is a separate floating window beside the assembly panel (left ${b.style.left})`);
  const l0 = parseFloat(b.style.left), head = b.querySelector('.bom-head')!;
  head.dispatchEvent(new w.PointerEvent('pointerdown', { clientX: 400, clientY: 70, bubbles: true }));
  w.dispatchEvent(new w.PointerEvent('pointermove', { clientX: 350, clientY: 100 })); w.dispatchEvent(new w.PointerEvent('pointerup', {}));
  ok(Math.abs(parseFloat(b.style.left) - l0 + 50) < 1e-6, `drag its title bar to move it (CSS resize: both for size) (left ${l0} → ${b.style.left})`);
  A.popBom(false); A.toggleBom(false);
  ok(A.el.contains(b) || b.classList.contains('hidden'), 'Dock puts it back');
}

// ——— export ———
const dir = mkdtempSync(join(tmpdir(), 'dwg-'));
await dclick('pdf'); await ready();
let dl = downloads.at(-1);
const pdf = Buffer.from(await dl.arrayBuffer());
writeFileSync(join(dir, 'd.pdf'), pdf);
const info = execFileSync('pdfinfo', [join(dir, 'd.pdf')]).toString();
ok(/\.pdf$/.test(dl.name) && /Pages:\s+2/.test(info), `PDF export: ${dl.name}, 2 pages`);
const txt = execFileSync('pdftotext', ['-layout', join(dir, 'd.pdf'), '-']).toString();
ok(/THOMAS CUSTOM FURNITURE CO\./.test(txt) && /SECTION A-A/.test(txt) && /TCF-200/.test(txt) && /Ø10|ø10/.test(txt), `the PDF text has the title block, section label, BOM and the Ø callout ${[/THOMAS CUSTOM FURNITURE CO\./, /SECTION A-A/, /TCF-200/, /Ø10|ø10/].map((r) => +r.test(txt)).join('')} ${(txt.match(/SECT.{0,30}/g) ?? []).join(' | ')}`);
await dclick('dxf'); await ready();
dl = downloads.at(-1);
const dxf = await dl.text();
ok(/\.dxf$/.test(dl.name) && dxf.includes('AC1009') && dxf.includes('BOM') && dxf.includes('HIDDEN'), `DXF export of the active sheet: ${dl.name}`);

// ——— persistence, undo, back to model ———
const saved = parseProject(serializeProject(S().state, { units: 'mm', depthMm: 18, extrudeOp: 'new', recliner: { visible: false, leverDeg: 0 } }));
ok(saved.doc.drawing?.sheets.length === 2 && saved.doc.drawing.sheets[0].dims.length === 7, 'sheets, views and annotations save with the project');
await select('sheet', doc().sheets[0].id);
ok(sheet().kind === 'part' && svgText().includes('SECTION A-A'), 'switch back to the part sheet');
// fix: adding a section keeps a scale the user picked (and warns when the views no longer fit)
{
  await select('scale', '2'); const sc = sheet().scale, nv = sheet().views.length;
  await dclick('section'); await fill({ axis: 'X', offset: '' }); await ready();
  const st = $('.dwg-status').textContent ?? '';
  ok(sheet().views.length === nv + 1 && sheet().scale === sc && (/kept/.test(st) || /don’t all fit/.test(st)), `a new section keeps the user’s scale ${sc} (“${st.slice(0, 120)}”)`);
  M.runCommand('undo'); await tick(0); await ready();
}
const n = doc().sheets.length;
await dclick('del');
ok(doc().sheets.length === n - 1, 'Delete sheet');
M.runCommand('undo'); await tick(0); await ready();
ok(doc().sheets.length === n, 'Undo restores the sheet');
d.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'l', bubbles: true })); await tick(0);
ok(S().tool !== 'line', 'sketch shortcuts are inactive while the drawing workspace is open');
await dclick('close');
ok(ws().hidden, '◀ Back to model closes the workspace');
ok(M.palette && ['dwg-open', 'dwg-new-part', 'dwg-new-asm', 'dwg-pdf', 'dwg-dxf'].every((id) => $(`[data-action="${id}"]`)), 'Drawing ribbon group has the drawing commands');

console.log(`ui-drawing: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
