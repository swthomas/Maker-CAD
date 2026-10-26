/** Validates media/recliner.stl and media/sample-sketch.dxf (run after export:samples). */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import DxfParser from 'dxf-parser';
import { sketchToDXF } from '../src/dxf';
import { sceneItems, trianglesOf } from '../src/exportMesh';
import { LEVER_LEN, LEVER_MAX_DEG, poseRecliner } from '../src/recliner';
import { SAMPLE_COUNTS, SAMPLE_RECLINER_POSE, SAMPLE_SHAPES } from '../src/sampleSketch';
import { inspectBinarySTL } from '../src/stl';

const media = resolve(dirname(fileURLToPath(import.meta.url)), '../media');
function fail(msg: string): never {
  console.error('FAIL:', msg);
  process.exit(1);
}

// ——— STL ———
const raw = readFileSync(`${media}/recliner.stl`);
const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
const stl = inspectBinarySTL(buf);
const pose = poseRecliner(SAMPLE_RECLINER_POSE.leverT);
const expectedTris = trianglesOf(sceneItems([], pose.parts)).length / 9;
if (!stl.sizeOk || stl.headerCount !== stl.actualCount) fail(`STL header count ${stl.headerCount} vs ${stl.actualCount} records (size ${buf.byteLength})`);
if (stl.headerCount !== expectedTris) fail(`STL has ${stl.headerCount} triangles, model produces ${expectedTris}`);
if (!stl.normalsFinite || !stl.normalsUnit) fail('STL normals not finite/unit');
if (!stl.verticesFinite) fail('STL vertices not finite');
const [minX, minY, minZ] = stl.bbox.min, [maxX, maxY, maxZ] = stl.bbox.max;
const W = maxX - minX, D = maxY - minY, H = maxZ - minZ;
// Chair is ~816 wide at the arms plus the lever knob outside the right rail (≈849), sits on the floor (Z up), ~1.0–1.3 m tall/deep in mm.
if (W < 820 || W > 870) fail(`STL width ${W.toFixed(1)} mm not ≈849`);
if (Math.abs(minZ) > 0.01) fail(`STL not sitting on Z=0 (minZ ${minZ})`);
if (H < 900 || H > 1300 || D < 900 || D > 1600) fail(`STL bbox ${W.toFixed(0)}×${D.toFixed(0)}×${H.toFixed(0)} mm out of range`);
// The exported lever is posed, not static: the oak knob (only geometry beyond x 428: arms end at 408, the rev 7 turned shaft end at 425.2) must sit where the posed lever puts it,
// which at full is the upright position swung through the full lever chord. STL is Z-up: STL (x, y, z) = world (x, −z, y).
{
  const dv = new DataView(buf);
  let n = 0, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < stl.actualCount; i++) for (let v = 0; v < 3; v++) {
    const o = 84 + i * 50 + 12 + v * 12;
    if (dv.getFloat32(o, true) > 428) { const Y = dv.getFloat32(o + 4, true), Z = dv.getFloat32(o + 8, true); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); z0 = Math.min(z0, Z); z1 = Math.max(z1, Z); n++; }
  }
  if (!n) fail('STL: no lever knob geometry beyond x 428');
  const knob = { y: (z0 + z1) / 2, z: -(y0 + y1) / 2 }; // bbox centre of the knob cylinder
  const want = pose.parts.find((p) => p.id === 'lever-knob')!.position;
  const up = poseRecliner(0).parts.find((p) => p.id === 'lever-knob')!.position;
  if (Math.hypot(knob.y - want.y, knob.z - want.z) > 1) fail(`STL lever knob at y ${knob.y.toFixed(1)} z ${knob.z.toFixed(1)}, posed model says y ${want.y.toFixed(1)} z ${want.z.toFixed(1)}`);
  const chord = Math.hypot(knob.y - up.y, knob.z - up.z), expect = 2 * LEVER_LEN * Math.sin(((SAMPLE_RECLINER_POSE.leverT * LEVER_MAX_DEG) * Math.PI) / 360);
  if (Math.abs(chord - expect) > 1) fail(`STL lever knob moved ${chord.toFixed(1)} mm from upright, expected ${expect.toFixed(1)}`);
  console.log(`STL lever ok: knob at y ${knob.y.toFixed(1)} / z ${knob.z.toFixed(1)} (posed ${want.y.toFixed(1)} / ${want.z.toFixed(1)}), ${chord.toFixed(1)} mm from its upright position (expected chord ${expect.toFixed(1)})`);
}
console.log(`STL ok: ${stl.headerCount} triangles (header = records = model), normals finite/unit, bbox ${W.toFixed(1)} × ${D.toFixed(1)} × ${H.toFixed(1)} mm (X × Y × Z, Z up) min [${stl.bbox.min.map((v) => v.toFixed(1)).join(', ')}] max [${stl.bbox.max.map((v) => v.toFixed(1)).join(', ')}]`);

// ——— DXF ———
const parser = new DxfParser();
type Ent = { type: string; vertices?: { x: number; y: number }[]; radius?: number; shape?: boolean; center?: { x: number; y: number } };
function countDXF(text: string, label: string) {
  const dxf = parser.parseSync(text) as unknown as { header: Record<string, unknown>; entities: Ent[] };
  if (!dxf) fail(`${label}: parse returned null`);
  const counts: Record<string, number> = {};
  for (const e of dxf.entities) counts[e.type] = (counts[e.type] ?? 0) + 1;
  if (dxf.header['$INSUNITS'] !== 4) fail(`${label}: $INSUNITS ${dxf.header['$INSUNITS']} (expected 4 = mm)`);
  return { dxf, counts };
}
const fileText = readFileSync(`${media}/sample-sketch.dxf`, 'utf8');
if (fileText !== sketchToDXF(SAMPLE_SHAPES, 'r12')) fail('sample-sketch.dxf is stale vs the exporter');
const r12 = countDXF(fileText, 'R12');
if (r12.counts.LINE !== SAMPLE_COUNTS.LINE || r12.counts.CIRCLE !== SAMPLE_COUNTS.CIRCLE || r12.counts.POLYLINE !== SAMPLE_COUNTS.RECT || Object.keys(r12.counts).length !== 3) {
  fail(`R12 entity counts ${JSON.stringify(r12.counts)} vs sketch ${JSON.stringify(SAMPLE_COUNTS)}`);
}
for (const e of r12.dxf.entities) {
  if (e.type === 'POLYLINE' && (e.vertices?.length !== 4 || !e.shape)) fail('R12 POLYLINE should be closed with 4 vertices');
}
const radii = r12.dxf.entities.filter((e) => e.type === 'CIRCLE').map((e) => e.radius).sort((a, b) => a! - b!);
if (JSON.stringify(radii) !== JSON.stringify([4, 4, 4, 4, 15])) fail(`circle radii ${radii}`);
const board = r12.dxf.entities.find((e) => e.type === 'POLYLINE')!;
const bx = board.vertices!.map((v) => v.x), by = board.vertices!.map((v) => v.y);
if (Math.max(...bx) - Math.min(...bx) !== 300 || Math.max(...by) - Math.min(...by) !== 200) fail('board polyline is not 300 × 200 mm');
const lw = countDXF(sketchToDXF(SAMPLE_SHAPES, 'lw'), 'LW');
if (lw.counts.LWPOLYLINE !== SAMPLE_COUNTS.RECT || lw.counts.LINE !== SAMPLE_COUNTS.LINE || lw.counts.CIRCLE !== SAMPLE_COUNTS.CIRCLE) fail(`LW counts ${JSON.stringify(lw.counts)}`);
console.log(`DXF ok (dxf-parser): R12 file LINE=${r12.counts.LINE} CIRCLE=${r12.counts.CIRCLE} POLYLINE=${r12.counts.POLYLINE} (closed, 4 vertices) · LW variant LWPOLYLINE=${lw.counts.LWPOLYLINE} · $INSUNITS=4 (mm) · board 300×200, radii ${radii.join('/')}`);
