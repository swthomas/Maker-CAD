/**
 * maker-cad.import 1.2 profile.shape kinds: ring (round tops, edge bands), arc (arched / bent rails), top-rounded
 * (arched headboards, chair backs). Writes / checks docs/examples/profile-shape-1.2.json, binds, regeneration,
 * exact profile + .exact.dxf, versioning (1.2 written only when a 1.2 kind is used), and the error messages.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import { initCSGNode } from '../src/csgNode';
import { readImport, toImportFile, validateImport, profileExtents, type ImportFile } from '../src/importFormat';
import { shapeExact, shapeHolePolygons, shapePolygon, ringSegments, ARC_SEGMENTS, flushInlayNudge, flushInlays } from '../src/importFormat/shape';
import { outlineDeviation, OUTLINE_TOL_MM } from '../src/importFormat/model';
import { CHORD_TOL_MM } from '../src/tess';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { partsFromImported } from '../src/fab/fromParts';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';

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
type Shape = Obj;
const part = (id: string, name: string, shape: Shape, depth: number, position: number[], bind: Record<string, string>, materialId = 'walnut', rotation?: number[]) => {
  const inline = { outer: shapePolygon(shape as never).map(([x, y]) => [r3(x), r3(y)]), holes: shapeHolePolygons(shape as never).map((h) => h.map(([x, y]) => [r3(x), r3(y)])) };
  return { id, name, kind: 'extrusion', materialId, dimensions: { depth }, transform: { position: { x: position[0], y: position[1], z: position[2] }, ...(rotation ? { rotation: { x: rotation[0], y: rotation[1], z: rotation[2] } } : {}) }, profile: { shape, outer: inline.outer, ...(inline.holes.length ? { holes: inline.holes } : {}) }, bind };
};
const sample = {
  format: 'maker-cad.import', formatVersion: '1.2', units: 'mm',
  piece: { id: 'shape-kinds-1.2-sample', title: 'Round top, arched rail, arched back (profile.shape 1.2 sample)' },
  materials: [{ id: 'walnut', name: 'Black walnut', kind: 'wood', species: 'Juglans nigra' }],
  parameters: { diameter: { value: 1200, min: 900, max: 1500 }, band: { value: 60, min: 40, max: 100 }, span: { value: 900, min: 600, max: 1200 }, rise: { value: 80, min: 0, max: 200 }, railWidth: { value: 70 }, backHeight: { value: 520, min: 400, max: 700 } },
  parts: [
    // round top edge band: a ring with a wall thickness (its own inner circle is the hole)
    part('edge-band', 'Round top edge band', { kind: 'ring', width: 1200, height: 1200, thickness: 60 }, 30, [0, 735, 0], { 'profile.shape.width': 'diameter', 'profile.shape.height': 'diameter', 'profile.shape.thickness': 'band' }, 'walnut', [90, 0, 0]),
    // arched apron / crest rail: a band of constant thickness under an arc through the chord ends and the apex
    part('arched-rail', 'Arched rail', { kind: 'arc', width: 900, rise: 80, thickness: 70 }, 22, [0, 600, -300], { 'profile.shape.width': 'span', 'profile.shape.rise': 'rise', 'profile.shape.thickness': 'railWidth' }),
    // arched back panel: straight sides and bottom, a circular arch on top
    part('arched-back', 'Arched back panel', { kind: 'top-rounded', width: 900, height: 520, rise: 120 }, 19, [0, 1000, -320], { 'profile.shape.width': 'span', 'profile.shape.height': 'backHeight' }),
  ],
};
// written to a temp dir (the committed docs/examples/profile-shape-1.2.json is not rewritten by the test run); the
// committed example must still match what the generator produces
const out = join(mkdtempSync(join(tmpdir(), 'maker-cad-shape-')), 'profile-shape-1.2.json');
writeFileSync(out, JSON.stringify(sample, null, 2) + '\n');
// regenerate the committed example deliberately (not on every test run): tsx scripts/test-shape-kinds.ts --write-example
if (process.argv.includes('--write-example')) writeFileSync(resolve(repo, 'docs/examples/profile-shape-1.2.json'), JSON.stringify(sample, null, 2) + '\n');
{ const committed = JSON.parse(readFileSync(resolve(repo, 'docs/examples/profile-shape-1.2.json'), 'utf8'));
  const dev = (a: Obj, b: Obj) => a.parts.reduce((m: number, p: Obj, i: number) => (p.kind === 'extrusion' ? Math.max(m, outlineDeviation(p.profile.outer, b.parts[i].profile.outer)) : m), 0);
  ok(committed.parts.length === sample.parts.length && JSON.stringify(committed.parts.map((p: Obj) => p.profile?.shape ?? null)) === JSON.stringify(sample.parts.map((p: Obj) => p.profile?.shape ?? null)) && dev(committed, sample) <= OUTLINE_TOL_MM, `docs/examples/profile-shape-1.2.json matches the generator (same shapes; outlines within ${OUTLINE_TOL_MM} mm: ${dev(committed, sample).toFixed(3)})`); }

ok(ours(sample) === 'ok', `docs/examples/profile-shape-1.2.json valid against our schema (${ours(sample)})`);
const v = validateImport(sample);
ok(v.ok && v.warnings.length === 0, `…and the importer: ok, ${v.warnings.length} warnings ${v.warnings.map((w) => w.message)}`);
const r = readImport(JSON.stringify(sample));
const P = (id: string, parts = r.parts!): Obj => parts.find((p) => p.id === id)!;
const eb = P('edge-band'), ar = P('arched-rail'), bk = P('arched-back');
ok(r.ok && eb.profile.outer.length === ringSegments(eb.profile.shape) && eb.profile.holes?.length === 1 && near(profileExtents(eb.profile.holes[0]).width, 1080), `ring: ${ringSegments(eb.profile.shape)}-point circle (chord error < ${CHORD_TOL_MM} mm), inner hole Ø${profileExtents(eb.profile.holes![0]).width.toFixed(1)}`);
const ae = profileExtents(ar.profile.outer);
ok(ar.profile.outer.length >= 2 * (ARC_SEGMENTS + 1) && near(ae.width, 900, 0.5) && near(Math.max(...ar.profile.outer.map((p: number[]) => p[1])), 80), `arc: outer edge spans the 900 chord, apex at y = rise (80); ${ae.width.toFixed(1)} wide`);
const be = profileExtents(bk.profile.outer);
ok(near(be.width, 900) && near(be.height, 520), `top-rounded: ${be.width.toFixed(1)} × ${be.height.toFixed(1)}`);
const ex = (p: Obj) => shapeExact(p.profile)!;
ok(ex(eb).outer.segs.every((s) => s.kind === 'arc') && 'circle' in (ex(eb).holes?.[0] ?? {}), 'exact: ring = two arcs + a circle hole');
ok(ex(ar).outer.segs.filter((s) => s.kind === 'arc').length === 2 && ex(bk).outer.segs.filter((s) => s.kind === 'arc').length === 1, 'exact: arc band = 2 arcs + 2 lines; top-rounded = 3 lines + 1 arc');

// binds regenerate the outline, the exact profile and the .exact.dxf
const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
ok(sd.setParameter('diameter', 1300) === null && sd.setParameter('rise', 120) === null && sd.setParameter('backHeight', 600) === null, 'edit diameter 1300, rise 120, backHeight 600');
const parts = sd.state.parts ?? [];
ok(near(profileExtents(P('edge-band', parts).profile.outer).width, 1300) && near(profileExtents(P('edge-band', parts).profile.holes[0]).width, 1180), 'ring follows: Ø1300, hole Ø1180');
ok(near(Math.max(...P('arched-rail', parts).profile.outer.map((p: number[]) => p[1])), 120), 'arc follows: apex 120');
ok(near(profileExtents(P('arched-back', parts).profile.outer).height, 600), 'top-rounded follows: 600 tall');
const fab = partsFromImported(sd.state).parts;
const dxfOf = (id: string) => fab.find((p) => p.sources.includes(id))?.exactDxf ?? '';
const bulges = (d: string) => (d.match(/\n42\n/g) ?? []).length;
ok(bulges(dxfOf('arched-rail')) >= 2 && bulges(dxfOf('arched-back')) >= 1, `.exact.dxf true arcs: rail ${bulges(dxfOf('arched-rail'))}, back ${bulges(dxfOf('arched-back'))}, band ${bulges(dxfOf('edge-band'))}`);
const ed = toImportFile(parts, sd.state.piece, {}) as ImportFile & Obj;
ok(ed.formatVersion === '1.2' && ours(ed) === 'ok' && validateImport(ed).ok, `export: formatVersion ${ed.formatVersion}, valid (${ours(ed)})`);
const only11 = structuredClone(sample); only11.parts = [part('top', 'Top', { kind: 'rounded-rect', width: 900, height: 600, radius: 20 }, 25, [0, 0, 0], {})] as never;
ok((toImportFile(readImport(JSON.stringify(only11)).parts!, readImport(JSON.stringify(only11)).piece, {}) as ImportFile).formatVersion === '1.1', 'a file with only rect / rounded-rect is still written as 1.1');

// versioning + errors
const as11 = structuredClone(sample); as11.formatVersion = '1.1';
ok(validateImport(as11).ok && validateImport(as11).warnings.some((w) => /1\.2/.test(w.message)), `declared 1.1 with 1.2 kinds: loads, warns (${validateImport(as11).warnings.map((w) => w.message)[0]})`);
const bad = (mut: (s: Obj) => void, re: RegExp, what: string) => { const f = structuredClone(sample) as Obj; mut(f); const vv = validateImport(f); ok(!vv.ok && vv.errors.some((e) => re.test(e.message)), `${what}: ${vv.errors.map((e) => e.message)[0]}`); };
bad((f) => { f.parts[1].profile.shape.rise = 500; }, /half the chord/, 'arc rise > half the chord is an error');
bad((f) => { f.parts[1].profile.shape.thickness = 0; }, /thickness|greater than 0/, 'arc without a thickness is an error');
bad((f) => { f.parts[0].profile.shape.thickness = 700; }, /thickness/, 'ring band thicker than the radius is an error');
bad((f) => { f.parts[2].profile.shape.rise = 800; }, /rise/, 'top-rounded rise > height / half width is an error');
const unk = structuredClone(sample) as Obj; unk.parts[2].profile.shape.kind = 'gothic-arch';
ok(validateImport(unk).ok && validateImport(unk).warnings.some((w) => /not known/.test(w.message)), 'an unknown kind (newer file) loads from the inline outline with a warning');

// flush inlays (bed qa-bed side-rail stone strip): drawn in front of the host's coplanar face
{
  const bed = JSON.parse(readFileSync(resolve(repo, 'scripts/fixtures/design-json/bench-1b2/exports/bed-stone-throughout.tcf.json'), 'utf8'));
  const parts = (bed.makerCad?.parts ?? bed.parts) as PartDef[];
  const inl = flushInlays(parts);
  ok(inl.get('rail-left-inlay') === 'rail-left' && inl.get('rail-right-inlay') === 'rail-right', `bed stone throughout: side-rail stone strips are flush inlays of their rails (${[...inl].map(([a, b]) => `${a}→${b}`).join(', ')})`);
  ok(!inl.has('rail-left') && !inl.has('post-fl-clad-x'), 'hosts and surface-mounted cladding are not inlays');
  const nd = flushInlayNudge(parts, inl);
  ok(JSON.stringify(nd.get('rail-left-inlay')) === '[-0.3,0,0]' && JSON.stringify(nd.get('rail-right-inlay')) === '[0.3,0,0]', `photoreal export nudges each strip 0.3 mm out through its shared face (${JSON.stringify([...nd])})`);
}
// Gauge r10 / B: the viewport draws exact arcs finer (0.02 mm chord or ≤ 4° a segment); the file's outline is untouched
{
  const { displayPart, partBox, viewGeometry, geometryWorldBox, partMatrix } = await import('../src/parts3d');
  const { readImport } = await import('../src/importFormat');
  const r = readImport(readFileSync(resolve(repo, 'scripts/fixtures/design-json/gauge-r10/rb1-table-metal-throughout.tcf.json'), 'utf8'));
  const band = r.parts!.find((p) => p.id === 'top-band')! as Extract<PartDef, { kind: 'extrusion' }>, d = displayPart(band) as typeof band;
  // corner centre of the outer (+x, +y) corner: (w/2 − R, h/2 − R) = (1141, 455.5), R 78
  const corner = d.profile.outer.filter(([x, y]) => x >= 1141 - 1e-6 && y >= 455.5 - 1e-6);
  let chord = 0, step = 0;
  for (let i = 1; i < corner.length; i++) { const a = corner[i - 1], b = corner[i], m = [(a[0] + b[0]) / 2 - 1141, (a[1] + b[1]) / 2 - 455.5]; chord = Math.max(chord, 78 - Math.hypot(m[0], m[1])); step = Math.max(step, Math.abs(Math.atan2(b[1] - 455.5, b[0] - 1141) - Math.atan2(a[1] - 455.5, a[0] - 1141)) * 180 / Math.PI); }
  ok(corner.length - 1 >= 30 && chord <= 0.02 + 1e-9 && step <= 4 + 1e-9, `ring band R78 corner drawn in ${corner.length - 1} segments (chord error ${chord.toFixed(4)} mm, ≤ ${step.toFixed(2)}° a segment; the file outline has ${band.profile.outer.filter(([x, y]) => x >= 1141 - 1e-6 && y >= 455.5 - 1e-6).length - 1})`);
  ok(JSON.stringify(band.profile.outer) === JSON.stringify((r.parts!.find((p) => p.id === 'top-band') as typeof band).profile.outer) && d !== band, 'displayPart leaves the part as read unchanged (exports, audits)');
  const vb = geometryWorldBox(viewGeometry(band, { edges: false }), partMatrix(band)), pb = partBox(band);
  const dv = Math.max(...[0, 1, 2].flatMap((k) => [Math.abs(vb.min.getComponent(k) - pb.min.getComponent(k)), Math.abs(vb.max.getComponent(k) - pb.max.getComponent(k))]));
  ok(dv <= 0.5, `drawn band's bounding box within ${dv.toFixed(3)} mm of the part's (±0.5)`);
}
// Gauge r10: a wood core filling a one-piece ring band's hole is not an inlay of the band (it was drawn in front of it,
// hiding the copper's straight sides); the four-piece rb1 apron inlays still are
{
  const mt = JSON.parse(readFileSync(resolve(repo, 'scripts/fixtures/design-json/gauge-r10/rb1-table-metal-throughout.tcf.json'), 'utf8'));
  const inl = flushInlays(mt.parts as PartDef[]);
  ok(!inl.has('top') && inl.get('apron-front-inlay') === 'apron-front', `one-piece ring band: the core is not an inlay of the band; apron inlays are (${[...inl].map(([a, b]) => `${a}→${b}`).join(', ')})`);
}
console.log(`\nshape-kinds: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
