/** Phase 5 screenshots: real drawing PDFs from the drawing engine + B-rep kernel (no browser), rendered to PNG with
 * pdftoppm into media-dev/phase5/. Part sheets (Tabloid, Letter, A4) with dimensions, hole callouts, notes and
 * sections, and an assembly sheet (A3) with its BOM table. Writes only media-dev/phase5/. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { projectViews, type BodySpec, type Proj2D } from '../src/drawing/projectKernel';
import { addSection, addViews, autoLayout, holeCallout, newSheet, viewSpecs } from '../src/drawing/layout';
import { buildPage, toSheet, type BomLine, type Page } from '../src/drawing/sheet';
import { pagesToPDF, pageToDXF } from '../src/drawing/writers';
import type { Dim, P2, Sheet, SheetSize, ViewKind } from '../src/drawing/types';
import type { Shape } from '../src/types';

const out = 'media-dev/phase5';
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) rmSync(join(out, f));
const rc = await loadKernelNode();
const shapes = [
  { id: 'rail', kind: 'rect', x: 0, y: 0, w: 420, h: 90 },
  { id: 'plate', kind: 'rect', x: 0, y: 200, w: 120, h: 120 },
  { id: 'bore', kind: 'circle', cx: 60, cy: 260, r: 15 },
] as Shape[];
const tl = { features: [
  { id: 'e1', name: 'Apron rail', type: 'extrude', profile: 'rail', depth: 22, op: 'new' },
  { id: 'f1', name: 'Round ends', type: 'fillet', radius: 12, edges: 'vertical', target: 'e1' },
  { id: 'h1', name: 'Screw holes', type: 'hole', kind: 'counterbore', points: [{ x: 30, y: 45 }, { x: 390, y: 45 }], diameter: 6, depth: 'through', cbDiameter: 11, cbDepth: 6, target: 'e1' },
  { id: 'h2', name: 'Bracket hole', type: 'hole', kind: 'simple', points: [{ x: 210, y: 45 }], diameter: 10, depth: 12, target: 'e1' },
  { id: 'e2', name: 'Leg plate', type: 'extrude', profile: 'plate', depth: 12, op: 'new' },
  { id: 'c2', name: 'Corner chamfers', type: 'chamfer', distance: 15, edges: 'vertical', target: 'e2' },
  { id: 'e3', name: 'Bore', type: 'extrude', profile: 'bore', depth: 12, op: 'cut', target: 'e2' },
  { id: 'h3', name: 'Tapped holes', type: 'hole', kind: 'tapped', points: [{ x: 30, y: 230 }, { x: 90, y: 230 }, { x: 30, y: 290 }, { x: 90, y: 290 }], diameter: 6.8, depth: 'through', thread: 'M8', target: 'e2' },
], params: {}, rollback: null } as never;
const res = evaluateTimeline(rc, shapes, tl);
const [rail, plate] = res.bodies;
console.log(res.bodies.map((b) => b.name).join(', '), res.status?.filter?.((s: { error?: string }) => s.error) ?? '');

let n = 0;
const id = () => `d${++n}`;
const view = (s: Sheet, k: ViewKind | string) => (k.length === 1 ? s.views.find((v) => v.section?.label === k) : s.views.find((v) => v.kind === k))!.id;
const lin = (s: Sheet, k: string, a: P2, b: P2, dir: 'h' | 'v' | 'aligned', offset: number): Dim => ({ id: id(), type: 'linear', view: view(s, k), a, b, dir, offset });
const rad = (s: Sheet, k: string, c: P2, r: number, at: P2, diameter = false): Dim => ({ id: id(), type: 'radial', view: view(s, k), c, r, at, diameter });
const hole = (s: Sheet, k: string, c: P2, r: number, at: P2): Dim => ({ id: id(), type: 'hole', view: view(s, k), c, r, at, text: holeCallout(tl, 2 * r) });
const note = (x: number, y: number, text: string, leader?: P2): Dim => ({ id: id(), type: 'note', x, y, text, ...(leader ? { leader } : {}) });

function sheetFor(o: { name: string; size: SheetSize; kind?: 'part' | 'assembly'; body?: string; material: string; number: string; views?: ViewKind[]; sections?: ['X' | 'Y' | 'Z', number][] }, bodies: BodySpec[], bom: BomLine[] = []) {
  let s = newSheet({ name: o.name, size: o.size, kind: o.kind, body: o.body, material: o.material, number: o.number, date: '2026-10-13' });
  s.title.drawnBy = 'S. Thomas';
  if (o.kind === 'assembly') s.bom = { x: 0, y: 0 };
  s = addViews(s, o.views);
  for (const [ax, off] of o.sections ?? []) s = addSection(s, ax, off);
  const proj = projectViews(rc, res, bodies, viewSpecs(s));
  s = autoLayout(s, proj, bom.length);
  return { s, proj, bom };
}
const sheets: { s: Sheet; proj: Record<string, Proj2D>; bom: BomLine[] }[] = [];

// 1 · Apron rail, Tabloid: standard views + section A-A through the holes
{
  const r = sheetFor({ name: 'Apron rail', size: 'Tabloid', body: rail.id, material: 'White oak', number: 'TCF-1001', sections: [['Y', 45]] }, [{ body: rail.id }]);
  const s = r.s;
  s.dims.push(
    lin(s, 'top', [0, 90], [420, 90], 'h', 22), lin(s, 'top', [30, 45], [390, 45], 'h', 33), lin(s, 'top', [420, 0], [420, 90], 'v', 16),
    lin(s, 'top', [0, 45], [30, 45], 'h', 33), lin(s, 'front', [420, 0], [420, 22], 'v', 8),
    rad(s, 'top', [408, 78], 12, [440, 112]),
    hole(s, 'top', [30, 45], 3, [70, -30]), hole(s, 'top', [210, 45], 5, [250, -30]),
    note(28, 66, 'NOTES:\n1. BREAK ALL SHARP EDGES 0.5\n2. FINISH: DANISH OIL, 3 COATS\n3. GRAIN RUNS LENGTHWISE'),
  );
  sheets.push(r);
}
// 2 · Leg plate, Letter: standard views, chamfers, bore, tapped holes
{
  const r = sheetFor({ name: 'Leg plate', size: 'Letter', body: plate.id, material: 'Steel A36', number: 'TCF-2001' }, [{ body: plate.id }]);
  const s = r.s;
  s.dims.push(
    lin(s, 'top', [0, 215], [120, 215], 'h', 0), // fixed below
    lin(s, 'top', [105, 200], [105, 320], 'v', 0),
    lin(s, 'top', [30, 230], [30, 290], 'v', -24),
    rad(s, 'top', [60, 260], 15, [100, 340], true),
    hole(s, 'top', [90, 290], 3.4, [140, 345]),
    lin(s, 'front', [120, 0], [120, 12], 'v', 8),
    lin(s, 'top', [30, 230], [90, 230], 'h', 0),
    { id: id(), type: 'angle', view: view(s, 'top'), v: [105, 200], a: [125, 200], b: [120, 215], r: 0 },
    note(0, 0, '4× CHAMFER 15 × 45°', [4, 211]),
    note(24, 60, 'NOTES:\n1. DEBURR ALL EDGES\n2. FINISH: BLACK POWDER COAT'),
  );
  sheets.push(r);
}
// 3 · Leg plate sections, A4
{
  const r = sheetFor({ name: 'Leg plate sections', size: 'A4', body: plate.id, material: 'Steel A36', number: 'TCF-2002', views: ['front', 'top'], sections: [['X', 60], ['Y', 230]] }, [{ body: plate.id }]);
  r.s.title.part = 'Leg plate — sections';
  r.s.dims.push(note(24, 60, 'SECTION A-A THROUGH THE BORE\nSECTION B-B THROUGH THE TAPPED HOLES'));
  sheets.push(r);
}
// 4 · Assembly, A3: rail on two leg plates, BOM
{
  const bodies: BodySpec[] = [{ body: rail.id }, { body: plate.id, pose: { axis: [0, 0, 1], angle: 0, t: [-10, -215, -12] } }, { body: plate.id, pose: { axis: [0, 0, 1], angle: 0, t: [310, -215, -12] } }];
  const bom: BomLine[] = [{ item: 1, partNo: 'TCF-1001', name: 'Apron rail', qty: 1, material: 'White oak' }, { item: 2, partNo: 'TCF-2001', name: 'Leg plate', qty: 2, material: 'Steel A36' }, { item: 3, partNo: 'HW-M8-25', name: 'Cap screw M8×25', qty: 8, material: 'Steel, zinc' }];
  const r = sheetFor({ name: 'Apron assembly', size: 'A3', kind: 'assembly', material: '', number: 'TCF-A100' }, bodies, bom);
  r.s.dims.push(note(30, 70, 'ASSEMBLY NOTES:\n1. PRE-DRILL Ø6.8 PILOTS FOR M8 INSERTS\n2. TORQUE M8 SCREWS TO 12 N·m'));
  sheets.push(r);
}

// fix the offsets that depend on the laid-out scale (keep the dimension lines clear of the views)
for (const { s } of sheets) for (const d of s.dims) if (d.type === 'linear' && d.offset === 0) d.offset = d.dir === 'h' ? (d.a[1] > 260 ? 8 : -8) : 8;
for (const { s } of sheets) for (const d of s.dims) if (d.type === 'angle' && d.r === 0) d.r = 12;
for (const { s, proj } of sheets) for (const d of s.dims) if (d.type === 'note' && d.leader && d.x === 0) { const v = s.views.find((x) => x.kind === 'top')!, P = toSheet(s, v, proj[v.id], d.leader); d.leader = P; d.x = P[0] - 40; d.y = P[1] - 16; }

const pages: Page[] = sheets.map(({ s, proj, bom }, i) => buildPage(s, { proj, bom, sheetNo: i + 1, sheetCount: sheets.length }));
const pdf = pagesToPDF(pages, { title: 'Apron rail set', author: 'Thomas Custom Furniture Co.' });
writeFileSync(join(out, 'apron-set.pdf'), pdf);
writeFileSync(join(out, 'apron-rail-tabloid.dxf'), pageToDXF(pages[0]));
execFileSync('pdftoppm', ['-png', '-r', '110', join(out, 'apron-set.pdf'), join(out, 'p')]);
const names = ['01-part-tabloid-apron-rail', '02-part-letter-leg-plate', '03-sections-a4-leg-plate', '04-assembly-a3-bom'];
for (const [i, f] of readdirSync(out).filter((f) => /^p-\d+\.png$/.test(f)).sort().entries()) execFileSync('mv', [join(out, f), join(out, `${names[i]}.png`)]);
console.log(execFileSync('pdfinfo', [join(out, 'apron-set.pdf')]).toString().split('\n').filter((l) => /Pages|Page size|Title/.test(l)).join(' · '));
console.log(readdirSync(out).join('\n'));
