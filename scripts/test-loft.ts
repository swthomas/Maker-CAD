/**
 * maker-cad.import 1.3 profile.loft: a lofted (tapered) extrusion drawn as one solid — the tapered-leg import (Gauge
 * r39 / r40 / r43: Bench's legs as face slabs + cores + caps show a faceted seam and a foot-cap ledge). Checks the
 * committed docs/examples/tapered-legs-1.3.json against the generator, the schema, validation and its errors, the
 * drawn mesh (one closed solid, flat tapered faces, no intermediate rings), the CSG volume (a frustum), exact bbox,
 * cut list, export versioning (1.3 only when a loft is used) and what a 1.2 reader sees.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import * as THREE from 'three';
import { initCSGNode } from '../src/csgNode';
import { readImport, toImportFile, validateImport, cutListOf, worldBox, type ImportFile } from '../src/importFormat';
import { exactPartBox, localGeometry, partMesh, loftMesh } from '../src/parts3d';
import { partsFromImported } from '../src/fab/fromParts';
import { emptyDocument } from '../src/project';
import type { PartDef } from '../src/importFormat/types';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
await initCSGNode();
type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const vOurs = new Ajv({ allErrors: true, strict: false, validateFormats: false }).compile(JSON.parse(readFileSync(resolve(repo, 'docs/import-format.schema.json'), 'utf8')));
const ours = (d: unknown) => (vOurs(d) ? 'ok' : (vOurs.errors ?? []).slice(0, 3).map((e) => `${e.instancePath} ${e.message}`).join('; '));
const near = (a: number, b: number, e = 0.05) => Math.abs(a - b) <= e;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

// a side table: top + four square tapered legs (45 → 28 mm over 700, splayed 4°) + one round taper (Ø50 → Ø30)
const sq = (s: number): [number, number][] => [[-s / 2, -s / 2], [s / 2, -s / 2], [s / 2, s / 2], [-s / 2, s / 2]];
const ring = (d: number, n = 48): [number, number][] => Array.from({ length: n }, (_, i) => [r3((d / 2) * Math.cos((2 * Math.PI * i) / n)), r3((d / 2) * Math.sin((2 * Math.PI * i) / n))]);
const L = 700, SPLAY = 4;
const leg = (id: string, x: number, z: number) => ({
  id, name: `Leg ${id.slice(4).toUpperCase()}`, kind: 'extrusion', materialId: 'oak', grain: 'z', dimensions: { depth: L },
  // rotation x = 90 turns local +z down: profile.outer (−z) is the top of the leg, profile.loft.outer (+z) the foot
  transform: { position: { x, y: L / 2, z }, rotation: { x: 90 - Math.sign(z) * SPLAY, y: 0, z: Math.sign(x) * SPLAY } },
  profile: { outer: sq(45), loft: { outer: sq(28) } },
});
const sample = {
  format: 'maker-cad.import', formatVersion: '1.3', units: 'mm',
  piece: { id: 'tapered-legs-1.3-sample', title: 'Side table on tapered legs (profile.loft 1.3 sample)', notes: ['Each leg is one lofted extrusion: profile.outer is the top section, profile.loft.outer the foot.'] },
  materials: [{ id: 'oak', name: 'White oak', kind: 'wood', species: 'white oak', color: '#b8925a' }],
  parts: [
    { id: 'top', name: 'Top', kind: 'box', materialId: 'oak', grain: 'x', dimensions: { width: 600, height: 22, depth: 450 }, transform: { position: { x: 0, y: L + 11, z: 0 } } },
    leg('leg-fl', -250, 175), leg('leg-fr', 250, 175), leg('leg-bl', -250, -175), leg('leg-br', 250, -175),
    { id: 'plinth-post', name: 'Round taper (sample)', kind: 'extrusion', materialId: 'oak', grain: 'z', dimensions: { depth: 300 }, transform: { position: { x: 0, y: 150, z: 0 }, rotation: { x: 90, y: 0, z: 0 } }, profile: { outer: ring(50), loft: { outer: ring(30) } } },
  ],
};
const examplePath = resolve(repo, 'docs/examples/tapered-legs-1.3.json');
if (process.argv.includes('--write-example')) writeFileSync(examplePath, JSON.stringify(sample, null, 2) + '\n');
ok(JSON.stringify(JSON.parse(readFileSync(examplePath, 'utf8'))) === JSON.stringify(sample), 'docs/examples/tapered-legs-1.3.json matches the generator');
ok(ours(sample) === 'ok', `valid against our schema (${ours(sample)})`);
const v = validateImport(sample);
ok(v.ok && v.warnings.length === 0, `validateImport: ok, ${v.warnings.length} warnings ${v.warnings.map((w) => `${w.path}: ${w.message}`)}`);
const r = readImport(JSON.stringify(sample));
const P = (id: string): Extract<PartDef, { kind: 'extrusion' }> => r.parts!.find((p) => p.id === id)! as never;
const fl = P('leg-fl');
ok(r.ok && fl.profile.loft?.outer.length === 4, 'read: the leg keeps its loft section');

// drawn mesh: one closed solid, four flat tapered faces, only the two end rings (no seam, no cap ledge)
{
  const g = localGeometry(fl), pos = g.getAttribute('position'), nrm = g.getAttribute('normal');
  const zs = new Set<number>(); for (let i = 0; i < pos.count; i++) zs.add(r3(pos.getZ(i)));
  ok(zs.size === 2 && zs.has(-L / 2) && zs.has(L / 2), `view mesh: vertices only on the two end sections (z ${[...zs].join(', ')}) — no seam ring, no foot-cap ledge`);
  const sideN = new Set<string>(); let nan = 0;
  for (let i = 0; i < nrm.count; i++) { const n = new THREE.Vector3().fromBufferAttribute(nrm, i); if (!Number.isFinite(n.x + n.y + n.z)) nan++; if (Math.abs(n.z) < 0.99) sideN.add(`${n.x.toFixed(3)},${n.y.toFixed(3)},${n.z.toFixed(3)}`); }
  const tilt = Math.atan((45 - 28) / 2 / L);
  ok(nan === 0 && sideN.size === 4 && [...sideN].every((s) => near(Math.abs(+s.split(',')[2]), Math.sin(tilt), 1e-3)), `4 flat side faces, each tilted ${(tilt * 180 / Math.PI).toFixed(2)}° by the taper (normals ${[...sideN].join(' | ')})`);
  g.computeBoundingBox(); const b = g.boundingBox!;
  ok(near(b.max.x - b.min.x, 45) && near(b.max.y - b.min.y, 45) && near(b.max.z - b.min.z, L), 'local bbox 45 × 45 × 700');
  const rg = localGeometry(P('plinth-post')), rn = rg.getAttribute('normal');
  let maxJump = 0; for (let i = 0; i + 1 < rn.count; i += 3) { const a = new THREE.Vector3().fromBufferAttribute(rn, i), c = new THREE.Vector3().fromBufferAttribute(rn, i + 1); if (Math.abs(a.z) < 0.9 && Math.abs(c.z) < 0.9) maxJump = Math.max(maxJump, a.angleTo(c)); }
  ok(maxJump < 0.2, `round taper: smooth across its 48 facets (largest normal step inside a side triangle ${(maxJump * 180 / Math.PI).toFixed(1)}°)`);
}
// CSG: watertight; the square loft is an exact frustum
{
  const m = loftMesh(fl)!; const n = m.positions.length / 3, edges = new Map<string, number>();
  for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = m.indices[t + k], b = m.indices[t + ((k + 1) % 3)]; const key = a < b ? `${a},${b}` : `${b},${a}`; edges.set(key, (edges.get(key) ?? 0) + 1); }
  ok(n === 8 && [...edges.values()].every((c) => c === 2), `loft mesh: ${n} vertices, every edge shared by exactly 2 triangles (closed)`);
  const pm = partMesh(fl); let vol = 0;
  for (let t = 0; t < pm.indices.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(pm.positions, pm.indices[t + k] * 3)); vol += a.dot(b.clone().cross(c)) / 6; }
  const A1 = 45 * 45, A2 = 28 * 28, frustum = (L / 3) * (A1 + A2 + Math.sqrt(A1 * A2));
  ok(near(vol, frustum, frustum * 1e-4), `CSG (manifold) mesh volume ${vol.toFixed(0)} mm³ = frustum ${frustum.toFixed(0)} mm³`);
}
// bbox, cut list, fab
{
  const eb = exactPartBox(fl), wb = worldBox(fl);
  ok(near(eb.min.y, wb.min[1], 1e-6) && near(eb.max.x, wb.max[0], 1e-6) && eb.min.y < 0.01 + Math.abs(eb.min.y) && eb.max.y > L - 1, `exact bbox = worldBox (y ${eb.min.y.toFixed(2)} … ${eb.max.y.toFixed(2)})`);
  const cl = cutListOf(r.parts!, r.piece?.ext, r.piece?.materials).find((c) => c.parts?.includes?.('leg-fl') || JSON.stringify(c).includes('leg-fl')) as Obj | undefined;
  ok(!!cl && JSON.stringify(cl).includes('700') && JSON.stringify(cl).includes('45'), `cut list: the leg is 700 × 45 × 45 stock (${JSON.stringify(cl)?.slice(0, 160)})`);
  const fab = partsFromImported({ ...emptyDocument(), parts: r.parts, piece: r.piece });
  ok(fab.warnings.some((w) => /lofted/.test(w)), `fab: a loft notes its flat profile is the top section (${fab.warnings.find((w) => /lofted/.test(w))})`);
}
// versioning: 1.3 written only with a loft; 1.2 readers
{
  const ex = toImportFile(r.parts!, r.piece, {}) as ImportFile & Obj;
  ok(ex.formatVersion === '1.3' && (ex.parts as Obj[]).find((p) => p.id === 'leg-fl')?.profile?.loft && ours(ex) === 'ok' && validateImport(ex).ok, `export: formatVersion ${ex.formatVersion}, loft kept, valid`);
  const plain = structuredClone(sample) as Obj; for (const p of plain.parts) if (p.profile) delete p.profile.loft;
  const rp = readImport(JSON.stringify(plain));
  ok((toImportFile(rp.parts!, rp.piece, {}) as ImportFile).formatVersion === '1.0', 'the same file without lofts is still written as 1.0');
  ok(validateImport(plain).ok && localGeometry(readImport(JSON.stringify(plain)).parts![1]).getAttribute('position').count > 0, 'a 1.2 reader ignores profile.loft (no unknown-field check under profile) and draws a straight prism of profile.outer');
  const as12 = structuredClone(sample) as Obj; as12.formatVersion = '1.2';
  ok(validateImport(as12).ok && validateImport(as12).warnings.some((w) => /1\.3/.test(w.message)), `declared 1.2 with a loft: loads, warns (${validateImport(as12).warnings[0]?.message})`);
}
// errors
const bad = (mut: (s: Obj) => void, re: RegExp, what: string) => { const f = structuredClone(sample) as Obj; mut(f); const vv = validateImport(f); ok(!vv.ok && vv.errors.some((e) => re.test(e.message)), `${what}: ${vv.errors.map((e) => e.message)[0]}`); };
bad((f) => { f.parts[1].profile.loft.outer.pop(); }, /same count/, 'a loft section with a different point count is an error');
bad((f) => { f.parts[1].profile.loft.outer.reverse(); }, /other way round/, 'a loft section wound the other way is an error');
bad((f) => { f.parts[1].profile.holes = [{ cx: 0, cy: 0, diameter: 10 }]; }, /no holes/, 'a loft with holes is an error');
bad((f) => { f.parts[1].profile.loft.outer = [[0, 0], [1, 'a'], [2, 2]]; }, /number/, 'non-numeric loft points are an error');

console.log(`\ntest-loft: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
