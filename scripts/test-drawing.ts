/** Phase 5 drawings: B-rep hidden-line projections (front / top / right / iso), section views with hatched cut faces,
 * auto layout + scale, linear / radial / angle dimensions, notes, hole callouts, BOM table, title block, and the
 * PDF (checked with poppler) and DXF writers. Real kernel, no browser. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { projectViews, cameraOf, toView, chainLoops } from '../src/drawing/projectKernel';
import { addSection, addViews, autoLayout, holeCallout, intersect, nearestCircle, nearestSegment, newSheet, snapPoint, viewSpecs, viewAt } from '../src/drawing/layout';
import { buildPage, dimText, dimValue, hatchLines, toSheet, fromSheet, viewRect, type Item } from '../src/drawing/sheet';
import { pageToDXF, pagesToPDF, pageToSVG, textWidth } from '../src/drawing/writers';
import { SCALES, SHEET_MM, scaleLabel, type Sheet, type Dim } from '../src/drawing/types';
import type { Shape } from '../src/types';

let pass = 0, fail = 0;
const ok = (name: string, c: unknown, extra = '') => { if (c) { pass++; console.log(`ok   ${name}`); } else { fail++; console.log(`FAIL ${name} ${extra}`); } };
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) <= e;
const rc = await loadKernelNode();
const shapes: Shape[] = [{ id: 'b', kind: 'rect', x: 0, y: 0, w: 100, h: 60 }, { id: 'p', kind: 'circle', cx: 200, cy: 30, r: 10 } as Shape];
const tl = { features: [
  { id: 'e', name: 'Plate', type: 'extrude', profile: 'b', depth: 20, op: 'new' },
  { id: 'h1', name: 'Through', type: 'hole', kind: 'simple', points: [{ x: 20, y: 30 }, { x: 80, y: 30 }], diameter: 8, depth: 'through' },
  { id: 'h2', name: 'Blind', type: 'hole', kind: 'simple', points: [{ x: 50, y: 30 }], diameter: 10, depth: 8 },
  { id: 'e2', name: 'Peg', type: 'extrude', profile: 'p', depth: 30, op: 'new' },
], params: {}, rollback: null } as never;
const res = evaluateTimeline(rc, shapes, tl);
const plate = res.bodies[0];
ok('model: plate with 3 holes + peg', res.bodies.length === 2 && plate.shape.faces.length >= 9, `${res.bodies.length} ${plate.shape.faces.length}`);

// ——— cameras ———
ok('front looks from −Y (x → X, y → Z); top from +Z (y → Y); right from +X (x → Y)', toView('front', [3, 7, 5]).join() === '3,5' && toView('top', [3, 7, 5]).join() === '3,7' && toView('right', [3, 7, 5]).join() === '7,5');
ok('iso camera is a unit direction from the front-right-top', near(Math.hypot(...cameraOf('iso').dir), 1) && cameraOf('iso').dir[2] > 0);

// ——— projections ———
let sheet: Sheet = addViews(newSheet({ name: 'Plate', size: 'Tabloid', material: 'White oak', date: '2026-10-14' }));
sheet = addSection(sheet, 'Y', 30);
const P = projectViews(rc, res, [{ body: plate.id }], viewSpecs(sheet));
const V = (k: string) => sheet.views.find((v) => v.kind === k)!;
const pf = P[V('front').id], pt = P[V('top').id], pr = P[V('right').id], pi = P[V('iso').id], ps = P[V('section').id];
ok('front view box 100 × 20', pf.box.map((v) => Math.round(v * 1000) / 1000).join() === '0,0,100,20', pf.box.join());
ok('right view box 60 × 20', near(pr.box[2] - pr.box[0], 60, 1e-6) && near(pr.box[3] - pr.box[1], 20, 1e-6), pr.box.join());
ok('top view: 3 full hole circles (Ø8, Ø8, Ø10) visible', pt.circles.filter((c) => c.full).length === 3 && pt.circles.filter((c) => near(c.r, 4, 1e-6)).length === 2 && pt.circles.some((c) => near(c.r, 5, 1e-6) && near(c.c[0], 50, 1e-6) && near(c.c[1], 30, 1e-6)), JSON.stringify(pt.circles));
ok('front view: hidden lines for the holes (dashed), none duplicating the outline', pf.hidden.length >= 6 && pf.hidden.every((l) => !(l.length === 4 && ((near(l[1], 0) && near(l[3], 0)) || (near(l[1], 20) && near(l[3], 20))))), `${pf.hidden.length}`);
const hiddenX = pf.hidden.filter((l) => l.length === 4 && near(l[0], l[2])).map((l) => Math.round(l[0] * 100) / 100).sort((a, b) => a - b);
ok('front hidden hole walls at x = 16, 24, 45, 55, 76, 84', [16, 24, 45, 55, 76, 84].every((x) => hiddenX.includes(x)), hiddenX.join());
ok('iso view has no hidden lines and more visible edges', pi.hidden.length === 0 && pi.visible.length >= 12);
ok('section A-A (Y = 30, through the hole centres): no hidden lines, hatched cut face', ps.hidden.length === 0 && ps.hatch.length >= 1, `${ps.hatch.length}`);
const area = (l: number[]) => { let a = 0; for (let i = 0; i < l.length; i += 2) { const j = (i + 2) % l.length; a += l[i] * l[j + 1] - l[j] * l[i + 1]; } return Math.abs(a / 2); };
const cutArea = ps.hatch.reduce((s, l) => s + area(l), 0);
ok('cut face area = 100×20 − 2×(8×20) − 10×8 = 1600 mm²', near(cutArea, 1600, 0.5), `${cutArea} in ${ps.hatch.length} loops`);
ok('chainLoops joins segments into closed loops', chainLoops([[0, 0, 1, 0], [1, 1, 0, 1], [1, 0, 1, 1], [0, 1, 0, 0]]).length === 1);

// ——— layout ———
sheet = autoLayout(sheet, P);
const [SW, SH] = SHEET_MM.Tabloid;
ok(`auto scale ${scaleLabel(sheet.scale)} fits every view inside the frame above the title block`, sheet.views.every((v) => { const r = viewRect(sheet, v, P[v.id]); return r[0] > 10 && r[2] < SW - 10 && r[1] > 44 && r[3] < SH - 10; }), sheet.views.map((v) => viewRect(sheet, v, P[v.id]).map((x) => x.toFixed(0)).join('/')).join(' '));
ok('third-angle placement: top above front, right beside front', V('top').id && sheet.views.find((v) => v.kind === 'top')!.y > sheet.views.find((v) => v.kind === 'front')!.y && sheet.views.find((v) => v.kind === 'right')!.x > sheet.views.find((v) => v.kind === 'front')!.x && Math.abs(sheet.views.find((v) => v.kind === 'right')!.y - sheet.views.find((v) => v.kind === 'front')!.y) < 1e-9);
ok('sheet scale: the largest standard scale that fits (1:1 for this part with a section on Tabloid; 2:1 would not)', sheet.scale === 1 && SCALES.includes(sheet.scale), scaleLabel(sheet.scale));
const fv = sheet.views.find((v) => v.kind === 'front')!;
const q = toSheet(sheet, fv, pf, [100, 20]);
ok('view ↔ sheet mapping round-trips', near(fromSheet(sheet, fv, pf, q)[0], 100) && near(fromSheet(sheet, fv, pf, q)[1], 20));
ok('viewAt finds the view under a sheet point', viewAt(sheet, P, q)?.id === fv.id);

// ——— annotations ———
const snap = snapPoint(pf, [99.2, 19.4], 2);
ok('snap to the nearest projected vertex', !!snap && near(snap[0], 100) && near(snap[1], 20), JSON.stringify(snap));
const tv = sheet.views.find((v) => v.kind === 'top')!;
const circ = nearestCircle(pt, [55.2, 30.3], 1.5);
ok('pick the Ø10 circle near its edge', !!circ && near(circ.r, 5), JSON.stringify(circ));
const seg = nearestSegment(pf, [50, 20.3], 1)!, seg2 = nearestSegment(pf, [100.2, 10], 1)!;
const vtx = intersect(seg, seg2)!;
ok('angle vertex from two edges', near(vtx[0], 100) && near(vtx[1], 20), JSON.stringify(vtx));
ok('hole callouts from the timeline: 2× Ø8 THRU, Ø10 ↧ 8, unknown → Ø', holeCallout(tl, 8) === '2× Ø8 THRU' && holeCallout(tl, 10) === 'Ø10 ↧ 8' && holeCallout(tl, 12.5) === 'Ø12.5');
ok('counterbore / tapped callouts', holeCallout({ features: [{ id: 'x', name: 'x', type: 'hole', kind: 'counterbore', points: [{ x: 0, y: 0 }], diameter: 6, depth: 'through', cbDiameter: 11, cbDepth: 6 }], params: {}, rollback: null } as never, 6) === 'Ø6 THRU\n⌴ Ø11 ↧ 6' && holeCallout({ features: [{ id: 'x', name: 'x', type: 'hole', kind: 'tapped', points: [{ x: 0, y: 0 }], diameter: 5, depth: 15, thread: 'M6' }], params: {}, rollback: null } as never, 5) === 'M6 TAP ↧ 15');
const dims: Dim[] = [
  { id: 'd1', type: 'linear', view: fv.id, a: [0, 0], b: [100, 0], dir: 'h', offset: -10 },
  { id: 'd2', type: 'linear', view: fv.id, a: [100, 0], b: [100, 20], dir: 'v', offset: 12 },
  { id: 'd3', type: 'radial', view: tv.id, c: circ!.c, r: circ!.r, at: [75, 75], diameter: true },
  { id: 'd4', type: 'angle', view: fv.id, v: vtx, a: [60, 20], b: [100, 0], r: 12 },
  { id: 'd5', type: 'hole', view: tv.id, c: [20, 30], r: 4, at: [5, 80], text: holeCallout(tl, 8) },
  { id: 'd6', type: 'note', x: 30, y: 60, text: 'NOTES:\n1. BREAK ALL SHARP EDGES 0.5\n2. FINISH: OIL + WAX' },
  { id: 'd7', type: 'linear', view: tv.id, a: [20, 30], b: [80, 30], dir: 'aligned', offset: 8 },
  { id: 'd8', type: 'radial', view: tv.id, c: [20, 30], r: 4, at: [0, 0], diameter: false },
];
ok('dimension values are model mm (sheet scale independent)', dimValue(dims[0]) === 100 && dimValue(dims[1]) === 20 && dimText(dims[2]) === 'Ø10' && dimText(dims[3]) === '90°' && dimText(dims[6]) === '60' && dimText(dims[7]) === 'R4');
sheet = { ...sheet, dims };
const page = buildPage(sheet, { proj: P, sheetNo: 1, sheetCount: 3 });
const texts = page.items.filter((i): i is Extract<Item, { t: 'text' }> => i.t === 'text').map((t) => t.s);
ok('page: every dimension text present', ['100', '20', 'Ø10', '90°', '2× Ø8 THRU', '60', 'R4', 'NOTES:', '2. FINISH: OIL + WAX'].every((s) => texts.includes(s)), texts.join(' | '));
ok('title block: company, part, scale, date, material, rev, sheet', ['THOMAS CUSTOM FURNITURE CO.', 'Plate', scaleLabel(sheet.scale), '2026-10-14', 'White oak', 'A', '1 / 3', 'TABLOID'].every((s) => texts.includes(s)));
ok('view labels incl. SECTION A-A and the cutting-plane letters', ['FRONT', 'TOP', 'RIGHT', 'ISOMETRIC', 'SECTION A-A'].every((s) => texts.includes(s)) && texts.filter((s) => s === 'A').length >= 3);
ok('hidden lines dashed, hatch present, arrows filled', page.items.some((i) => i.t === 'line' && i.layer === 'hidden' && !!i.dash) && page.items.filter((i) => i.t === 'line' && i.layer === 'hatch').length > 10 && page.items.filter((i) => i.t === 'fill').length >= 12);
ok('hatch lines stay inside a square', hatchLines([[0, 0, 10, 0, 10, 10, 0, 10]], 2).every((l) => l.every((v) => v >= -1e-9 && v <= 10 + 1e-9)) && hatchLines([[0, 0, 10, 0, 10, 10, 0, 10]], 2).length >= 6);
ok('hatch respects holes (even-odd)', hatchLines([[0, 0, 10, 0, 10, 10, 0, 10], [4, 4, 6, 4, 6, 6, 4, 6]], 1).some((l) => { const mx = (l[0] + l[2]) / 2, my = (l[1] + l[3]) / 2; return mx > 4.2 && mx < 5.8 && my > 4.2 && my < 5.8; }) === false);

// ——— assembly sheet with BOM ———
let asm = newSheet({ name: 'Plate assembly', size: 'A3', kind: 'assembly' });
asm = addViews(asm, ['front', 'top', 'iso']);
const AP = projectViews(rc, res, [{ body: plate.id }, { body: res.bodies[1].id, pose: { axis: [0, 0, 1], angle: 0, t: [-150, 0, 20] } }], viewSpecs(asm));
const bom = [{ item: 1, partNo: 'TCF-100', name: 'Plate', qty: 1, material: 'White oak' }, { item: 2, partNo: 'TCF-200', name: 'Peg', qty: 1, material: 'Black walnut' }];
asm = autoLayout(asm, AP, bom.length);
const af = AP[asm.views[0].id];
ok('posed instance: peg stands on the plate in the front view (height 50)', near(af.box[3] - af.box[1], 50, 1e-6), af.box.join());
const ap = buildPage(asm, { proj: AP, bom });
const at = ap.items.filter((i): i is Extract<Item, { t: 'text' }> => i.t === 'text').map((t) => t.s);
ok('assembly sheet: BOM table with header and rows', ['ITEM', 'PART NO.', 'NAME', 'QTY', 'MATERIAL', 'TCF-200', 'Peg', 'Black walnut'].every((s) => at.includes(s)) && !!asm.bom);
ok('A3 landscape page size', ap.w === 420 && ap.h === 297);

// ——— writers ———
const svg = pageToSVG(page);
ok('SVG: viewBox in mm, dashed hidden lines, title text', svg.includes('viewBox="0 0 431.8 279.4"') && /class="l-hidden"[^>]*stroke-dasharray/.test(svg) && svg.includes('THOMAS CUSTOM FURNITURE CO.'));
const pdf = pagesToPDF([page, ap], { title: 'Plate' });
const dir = mkdtempSync(join(tmpdir(), 'dwg-'));
writeFileSync(join(dir, 'd.pdf'), pdf);
const info = execFileSync('pdfinfo', [join(dir, 'd.pdf')]).toString();
ok('PDF opens in poppler: 2 pages, Tabloid then A3 landscape', /Pages:\s+2/.test(info) && /Page size:\s+1224 x 792 pts/.test(info), info.split('\n').filter((l) => /Pages|size/.test(l)).join(' / '));
const ptxt = execFileSync('pdftotext', ['-layout', join(dir, 'd.pdf'), '-']).toString('latin1');
ok('PDF text: title block, dimensions, Ø and ° survive (WinAnsi)', ['THOMAS CUSTOM FURNITURE CO.', 'SECTION A-A', '2× Ø8 THRU', 'Ø10', '90°', 'Black walnut'].every((s) => ptxt.includes(Buffer.from(s, 'utf8').toString('latin1')) || ptxt.includes(s)), ptxt.slice(0, 200));
execFileSync('pdftoppm', ['-png', '-r', '30', '-f', '1', '-l', '1', join(dir, 'd.pdf'), join(dir, 'p')]); if (process.env.DWG_KEEP) writeFileSync(process.env.DWG_KEEP, pdf);
ok('PDF rasterises (pdftoppm)', true);
const dxf = pageToDXF(page);
const ents = (layer: string) => (dxf.match(new RegExp(`\\nLINE\\n8\\n${layer}\\n`, 'g')) ?? []).length;
ok('DXF R12: LTYPE DASHED, HIDDEN layer uses it, lines on VISIBLE / HIDDEN / HATCH', dxf.includes('AC1009') && /\nLAYER\n2\nHIDDEN\n70\n0\n62\n8\n6\nDASHED/.test(dxf) && ents('VISIBLE') > 20 && ents('HIDDEN') > 4 && ents('HATCH') > 10, `${ents('VISIBLE')} ${ents('HIDDEN')} ${ents('HATCH')}`);
ok('DXF text: %%c for Ø, %%d for °', dxf.includes('%%c10') && dxf.includes('90%%d') && dxf.includes('THOMAS CUSTOM FURNITURE CO.'));
ok('DXF ends with EOF and balanced sections', dxf.trim().endsWith('EOF') && (dxf.match(/\nSECTION\n/g) ?? []).length === (dxf.match(/\nENDSEC\n/g) ?? []).length + 0);
ok('Helvetica widths for text anchoring', near(textWidth('A', 10), 0.667 * 13.8, 1e-9));

// ——— Phase 6 fix: dimension text stays clear of the section arrows / letters ———
{
  const tv = sheet.views.find((v) => v.kind === 'top')!, R = viewRect(sheet, tv, P[tv.id]);
  const yCut = toSheet(sheet, tv, P[tv.id], [0, 30])[1], xArrow = R[2] + 6;
  // a vertical 60 on the right whose dimension line runs right through the right-hand “A” arrow
  const probe: Sheet = { ...sheet, dims: [{ id: 'probe', type: 'linear', view: tv.id, a: [100, 0], b: [100, 60], dir: 'v', offset: xArrow - R[2] }] };
  const pg = buildPage(probe, { proj: P });
  const t = pg.items.find((i) => i.t === 'text' && i.s === '60' && i.layer === 'dim') as Extract<Item, { t: 'text' }>;
  const letter = pg.items.find((i) => i.t === 'text' && i.s === 'A' && Math.abs(i.x - (xArrow)) < 4) as Extract<Item, { t: 'text' }> | undefined;
  ok('dimension text slides along its line clear of the section arrow and letter', !!t && Math.abs(t.y - yCut) >= 4.5 && (!letter || Math.abs(t.y - letter.y) > 5), `text y ${t?.y.toFixed(1)} cut y ${yCut.toFixed(1)} letter y ${letter?.y.toFixed(1)}`);
  const free = buildPage({ ...probe, views: probe.views.filter((v) => v.kind !== 'section') }, { proj: P }).items.find((i) => i.t === 'text' && i.s === '60') as Extract<Item, { t: 'text' }>;
  ok('without a section the text stays centred on the dimension line', Math.abs(free.y - yCut) < 2.5);
  ok('new sheets default to Letter', newSheet({ name: 'x' }).size === 'Letter');
}
console.log(`drawing: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
