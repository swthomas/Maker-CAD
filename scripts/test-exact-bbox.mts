/**
 * Gauge r11 regression: the dump's bboxes come from the exact analytic geometry, never from display segment counts,
 * and display arcs always carry vertices at their endpoints and axis-aligned (0/90/180/270°) extremes.
 * The qa-sofa sofa crest rail (top-rounded arch, apex at y = 732.594) must dump 102 tall before and after a +100 width
 * edit; synthetic arcs / rings / rounded-rects at odd rotations must match a dense sampling of their exact loops.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { initCSGNode } from '../src/csgNode';
import { readImport } from '../src/importFormat';
import { arcQuadrantAngles, tessellateExact } from '../src/importFormat/model';
import { shapeExact, shapeHolePolygons, shapePolygon } from '../src/importFormat/shape';
import type { PartDef } from '../src/importFormat/types';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';
import { dumpBoxOf, makeDump, viewBoxOf } from '../src/dimDump';
import { displayPart, exactPartBox, partQuaternion } from '../src/parts3d';

let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
const near = (a: number, b: number, e = 1e-3) => Math.abs(a - b) <= e;
await initCSGNode();

// 1 · quadrant crossings
const H = Math.PI / 2;
ok(JSON.stringify(arcQuadrantAngles(0.1, Math.PI)) === JSON.stringify([H, Math.PI]), 'arc 0.1 → π + 0.1 crosses 90° and 180°');
ok(arcQuadrantAngles(H, H).length === 0, 'an arc ending exactly on 180° adds no interior break');
ok(JSON.stringify(arcQuadrantAngles(1, -2)) === JSON.stringify([0]), 'clockwise arc 1 → −1 rad crosses 0°');

// 2 · the qa-sofa crest rail
const FILE = 'scripts/fixtures/design-json/gauge-r11/qa-sofa-crest-arch.tcf.json';
const r = readImport(readFileSync(FILE, 'utf8'), { name: FILE });
ok(r.ok, 'qa-sofa reads');
const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
for (const step of [0, 100]) {
  if (step) ok(!sd.setParameter('width', (sd.state.piece!.parameters.width.value as number) + 100), 'width +100 accepted');
  const ps = sd.state.parts as PartDef[], d = makeDump(ps, sd.state.piece, dumpBoxOf, 'node');
  const c = d.parts.find((p) => p.id === 'crest-rail')!;
  ok(c.bbox.size[1] === 102 && c.bbox.max[1] === 732.594, `${step ? '+100: ' : ''}crest-rail dump 102 tall, top 732.594 (got ${c.bbox.size[1]}, ${c.bbox.max[1]})`);
  ok(d.overall.mm.height === 732.594, `${step ? '+100: ' : ''}dump overall height 732.594 (got ${d.overall.mm.height})`);
  const crest = ps.find((p) => p.id === 'crest-rail')!, v = viewBoxOf(crest);
  ok(near(v.max.y, 732.594, 1e-6) && near(v.min.y, 630.594, 1e-6), `${step ? '+100: ' : ''}display mesh reaches the apex (${v.max.y.toFixed(6)})`);
  const dp = displayPart(crest) as Extract<PartDef, { kind: 'extrusion' }>;
  ok(dp.profile.outer.some(([x, y]) => x === 0 && near(y, 51, 1e-9)), `${step ? '+100: ' : ''}display outline has a vertex at the apex (0, 51)`);
}

// 3 · synthetic curved parts at odd rotations: exact box = dense sampling of the exact loop
const dense = (p: Extract<PartDef, { kind: 'extrusion' }>) => {
  const ex = shapeExact(p.profile)!, q = partQuaternion(p), t = p.transform.position, b = new THREE.Box3(), d = p.dimensions.depth;
  for (const [x, y] of tessellateExact(ex.outer, 20000)) for (const z of [-d / 2, d / 2]) b.expandByPoint(new THREE.Vector3(x, y, z).applyQuaternion(q).add(new THREE.Vector3(t.x, t.y, t.z)));
  return b;
};
const shapes = [
  { kind: 'arc', width: 900, rise: 80, thickness: 70 }, { kind: 'arc', width: 300, rise: 150, thickness: 20 },
  { kind: 'top-rounded', width: 700, height: 520, rise: 120 }, { kind: 'ring', width: 1000, height: 1000, thickness: 60 },
  { kind: 'rounded-rect', width: 601, height: 333, radius: 47 },
] as const;
const rots = [[0, 0, 0], [0, 0, 37], [-11, 0, 0], [12, 33, -71]];
for (const s of shapes) for (const rot of rots) {
  const p = { id: 'x', name: 'x', kind: 'extrusion', dimensions: { depth: 25 }, transform: { position: { x: 13, y: 400, z: -7 }, rotation: { x: rot[0], y: rot[1], z: rot[2] } }, profile: { shape: s, outer: shapePolygon(s as never), holes: shapeHolePolygons(s as never) } } as unknown as Extract<PartDef, { kind: 'extrusion' }>;
  const e = exactPartBox(p), g = dense(p), v = viewBoxOf(p);
  const dv = Math.max(e.min.distanceTo(g.min), e.max.distanceTo(g.max));
  ok(dv < 1e-3, `${s.kind} ${s.width} rot ${rot.join('/')}: exact box = dense sampling (Δ ${dv.toExponential(1)})`);
  if (!rot[0] && !rot[1] && !rot[2]) { /* display extremes are in the part's own axes */ const under = Math.max(...[0, 1, 2].flatMap((i) => [v.min.getComponent(i) - e.min.getComponent(i), e.max.getComponent(i) - v.max.getComponent(i)])); ok(under < 1e-6, `${s.kind} ${s.width} rot ${rot.join('/')}: display mesh reaches every extreme (short by ${Math.max(0, under).toExponential(1)})`); }
}
console.log(`\nexact-bbox: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
