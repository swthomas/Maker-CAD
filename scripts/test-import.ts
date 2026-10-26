/**
 * maker-cad.import tests: schema validation (good + bad), the TCF adapter on the saved sample, round-trip
 * import → save → load (+ v1 migration, undo), transforms (a tabletop sits on its legs), parameters, exports
 * (STL watertight, STEP parse-back + occt, fabrication DXF), and the dev-server import proxy allowlist.
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import occtimportjs from 'occt-import-js';
import * as THREE from 'three';
import { edgeManifold, meshBBox, weld } from '../src/csg';
import { initCSGNode } from '../src/csgNode';
import { fabPackageForEditor, validateFabDXF } from '../src/fab';
import { readImport, toImportFile, validateImport, evalExpr, type ImportFile } from '../src/importFormat';
import { fetchImport } from '../src/importUI';
import { partBox, partExportItems, partMesh, partsBox } from '../src/parts3d';
import { emptyDocument, parseProject, serializeProject, type ProjectSettings } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';
import { checkSTEP } from '../src/step';
import { sceneSTEP } from '../src/stepScene';
import { trianglesOf } from '../src/exportMesh';
import type { DocumentState } from '../src/types';
import { checkProxyTarget, handleImportProxy } from './lib/importProxy';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(resolve(repo, p), 'utf8');
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else { fails++; console.log(`FAIL: ${m}`); } };
const near = (a: number, b: number, t = 1e-6) => Math.abs(a - b) <= t;
await initCSGNode();
const occt = await occtimportjs();

const SAMPLE = 'docs/samples/qa-sofa-v1.json';
const chairEx = JSON.parse(read('docs/examples/dining-chair.json')) as ImportFile;
const tableEx = JSON.parse(read('docs/examples/small-table.json')) as ImportFile;

// ——— 1. schema validation: good files ———
for (const [name, f] of [['dining chair', chairEx], ['small table', tableEx]] as const) {
  const v = validateImport(f);
  ok(v.ok && v.warnings.length === 0, `${name} example validates with no warnings (${JSON.stringify(v.errors)} ${JSON.stringify(v.warnings)})`);
}
ok(validateImport({ ...tableEx, formatVersion: 1 }).ok, 'formatVersion 1 (integer) accepted as 1.0');
{
  const v = validateImport({ ...tableEx, formatVersion: '1.4', futureField: { a: 1 } });
  ok(v.ok && v.warnings.some((w) => /newer than 1\.2/.test(w.message)) && v.warnings.some((w) => w.path === 'futureField' && /ignored/.test(w.message)), 'minor bump + unknown field: accepted with warnings (forward compatible)');
}

// ——— 2. schema validation: bad files, each with a clear message ———
const mut = (fn: (f: Record<string, any>) => void) => { const f = structuredClone(tableEx) as Record<string, any>; fn(f); return validateImport(f); }; // eslint-disable-line @typescript-eslint/no-explicit-any
const BAD: [string, (f: Record<string, any>) => void, RegExp][] = [ // eslint-disable-line @typescript-eslint/no-explicit-any
  ['format missing', (f) => { delete f.format; }, /^format: missing/],
  ['wrong format', (f) => { f.format = 'something-else'; }, /expected "maker-cad\.import"/],
  ['major version 2', (f) => { f.formatVersion = '2.0'; }, /different major version/],
  ['garbage version', (f) => { f.formatVersion = 'v-one'; }, /formatVersion: must be a version like/],
  ['units inch', (f) => { f.units = 'in'; }, /^units: must be "mm"/],
  ['no parts', (f) => { f.parts = []; }, /^parts: needs at least 1/],
  ['negative width', (f) => { f.parts[0].dimensions.width = -3; }, /parts\[0\]\(top\)\.dimensions\.width: must be greater than 0/],
  ['missing transform', (f) => { delete f.parts[1].transform; }, /parts\[1\]\(leg-fl\): missing required field “transform”/],
  ['bad kind', (f) => { f.parts[2].kind = 'sphere'; }, /parts\[2\]\(leg-fr\)\.kind: must be one of/],
  ['cylinder without diameter', (f) => { delete f.parts[10].dimensions.diameter; }, /parts\[10\]\(foot-glide-fl\)\.dimensions: missing required field “diameter”/],
  ['extrusion without profile', (f) => { delete f.parts[9].profile; }, /parts\[9\]\(shelf\): missing required field “profile”/],
  ['bad color', (f) => { f.materials[0].color = 'oak-ish'; }, /materials\[0\]\.color: has the wrong form/],
  ['mesh kind reserved', (f) => { f.parts[3].kind = 'mesh'; }, /"mesh" is reserved/],
  ['unknown material', (f) => { f.parts[2].materialId = 'teak'; }, /“teak” is not in materials\[\]/],
  ['duplicate part id', (f) => { f.parts[2].id = 'leg-fl'; }, /duplicate part id “leg-fl”/],
  ['duplicate material id', (f) => { f.materials[1].id = 'white-oak'; }, /duplicate material id/],
  ['parameter cycle', (f) => { f.parameters.a = { expression: 'b + 1' }; f.parameters.b = { expression: 'a * 2' }; }, /parameter cycle/],
  ['unknown parameter in bind', (f) => { f.parts[0].bind['transform.position.y'] = 'tableHieght - 1'; }, /unknown parameter “tableHieght”/],
  ['unbindable path', (f) => { f.parts[0].bind['materialId'] = '1'; }, /can't be bound/],
  ['hole outside profile', (f) => { f.parts[9].profile.holes = [{ cx: 2000, cy: 0, diameter: 10 }]; }, /holes\[0\]: is not fully inside profile\.outer/],
  ['zero quaternion', (f) => { f.parts[0].transform.quaternion = { x: 0, y: 0, z: 0, w: 0 }; }, /must be non-zero/],
  ['bound dimension ≤ 0', (f) => { f.parameters.topThickness.value = -5; }, /evaluates to ≤ 0/],
];
for (const [name, fn, re] of BAD) {
  const v = mut(fn);
  const msgs = v.errors.map((e) => `${e.path}: ${e.message}`);
  ok(!v.ok && msgs.some((m) => re.test(m)), `bad file “${name}” rejected with ${re} (got ${JSON.stringify(msgs)})`);
}
{
  const r = readImport('{ not json');
  ok(!r.ok && /not valid JSON/.test(r.errors[0]), 'invalid JSON → clear error');
}
ok(near(evalExpr('max(2, 3) * (10 - 4) / 2 + -1', () => 0), 8), 'expression evaluator: functions, precedence, unary minus');

// ——— 3. TCF adapter on the saved live sample ———
{
  const raw = JSON.parse(read(SAMPLE));
  const base = 'http://localhost:3000/exports/cad/qa-sofa-v1.json';
  const r = readImport(raw, { baseUrl: base });
  ok(r.ok && r.adaptedFrom === 'tcf-cad-neutral-0.1', `sample: detected and adapted (${r.errors.join('; ')})`);
  const parts = r.parts!;
  ok(parts.length === raw.parts.length && parts.length === 19, `sample: ${parts.length} parts`);
  const groups = Object.fromEntries([...new Set(parts.map((p) => p.group))].map((g) => [g, parts.filter((p) => p.group === g).length]));
  ok(JSON.stringify(groups) === JSON.stringify({ Legs: 4, Frame: 6, Seat: 2, Back: 7 }), `sample groups from Bench's selector names: ${JSON.stringify(groups)}`);
  const leg = parts.find((p) => p.id === 'leg-fl')!;
  ok(leg.kind === 'cylinder' && leg.dimensions.diameter === 57 && leg.dimensions.length === 300 && leg.dimensions.axis === 'y' && leg.name === 'Front left leg', 'cylinder: width → diameter, height → length, axis y, label → name');
  ok(parts.every((p) => p.estimated === true) && r.piece!.meta.estimated === true, 'estimated flag carried to the piece and every part');
  const mats = r.piece!.materials;
  ok(mats.length === 2 && mats.find((m) => m.id === 'hickory')?.kind === 'wood' && mats.find((m) => m.id === 'full_grain_semi')?.kind === 'upholstery' && mats.find((m) => m.id === 'full_grain_semi')?.color === '#9a5b2e', `materials deduped, kinds mapped, named colour → hex: ${JSON.stringify(mats)}`);
  ok(r.piece!.meta.imageUrls?.[0] === 'http://localhost:3000/uploads/studio/lineup/live-c-diningchair-steambent-walnut-1.jpg', `relative image URL resolved: ${r.piece!.meta.imageUrls?.[0]}`);
  ok(r.piece!.meta.category === 'chair' && r.piece!.meta.source?.sessionId === raw.source.sessionId && r.piece!.meta.source?.version === 'v1' && /piece: chair/.test(r.piece!.meta.brief ?? ''), 'category, source session/version and the brief (from answers)');
  ok(r.piece!.parameters.seatHeight?.value === 419 && r.piece!.overall?.height === 762, 'overall + seatHeight parameter');
  const b = partsBox(parts);
  ok(near(b.min.y, 0, 1e-6) && near(b.max.y, 762, 1e-6) && near(b.max.x - b.min.x, 559, 1e-6) && near(b.max.z - b.min.z, 610, 1e-6), `sample bbox = overall 559 × 762 × 610 (${b.min.toArray()} → ${b.max.toArray()})`);
  const seat = parts.find((p) => p.id === 'seat-board')!;
  ok(near(partBox(seat).min.y, partBox(leg).max.y), 'sample: seat board sits on the legs');
  ok(validateImport(toImportFile(parts, r.piece)).ok, 'adapted sample re-exports as a valid maker-cad.import file');
}

// ——— 4. round trip: import → save → load; undo; v1 migration ———
const settings: ProjectSettings = { units: 'mm', depthMm: 19, extrudeOp: 'new', recliner: { visible: false, leverDeg: 0 } };
{
  const r = readImport(chairEx);
  const doc: DocumentState = { ...emptyDocument(), shapes: [{ id: 'r1', kind: 'rect', x: 0, y: 0, w: 100, h: 50 }], parts: r.parts, piece: r.piece };
  const text = serializeProject(doc, settings, '2026-10-11T00:00:00Z');
  const j = JSON.parse(text);
  ok(j.version === 8 && j.parts.length === 11 && j.piece.meta.title === 'Walnut dining chair', 'project v5 carries parts + piece');
  const back = parseProject(text);
  ok(JSON.stringify(back.doc.parts) === JSON.stringify(r.parts) && JSON.stringify(back.doc.piece) === JSON.stringify(r.piece) && back.doc.shapes.length === 1, 'import → save → load round-trips parts and piece exactly');
  ok(serializeProject(back.doc, back.settings, '2026-10-11T00:00:00Z') === text, 'save → load → save is byte-identical');
  const sd = new SketchDoc();
  sd.load(back.doc);
  const splat = sd.state.parts!.find((p) => p.id === 'back-splat')!;
  ok(sd.updatePart({ ...splat, transform: { ...splat.transform, position: { ...splat.transform.position, y: 700 } } }) && sd.state.parts!.find((p) => p.id === 'back-splat')!.transform.position.y === 700, 'part edit is applied');
  sd.undo();
  ok(sd.state.parts!.find((p) => p.id === 'back-splat')!.transform.position.y === 650, 'undo part edit');
  sd.undo();
  ok((sd.state.parts ?? []).length === 0, 'undo import (load) → empty');
  sd.redo();
  ok(sd.state.parts!.length === 11, 'redo import');
  // v1 file migrates.
  const v1 = JSON.stringify({ format: 'maker-cad-project', version: 1, savedAt: 'x', app: 'Maker CAD', units: 'in', depthMm: 12, extrudeOp: 'new', recliner: { visible: true, leverDeg: 3 }, shapes: [{ id: 'a', kind: 'circle', cx: 0, cy: 0, r: 5 }], solids: [{ id: 's', sourceShapeId: 'a', kind: 'cylinder', width: 10, height: 10, depth: 4, cx: 0, cy: 0 }] });
  const m = parseProject(v1);
  ok(m.migratedFrom === 1 && m.doc.parts!.length === 0 && m.doc.piece === null && m.doc.solids.length === 1 && m.settings.units === 'in', 'v1 project migrates to v2 (no parts)');
  ok(JSON.parse(serializeProject(m.doc, m.settings)).version === 8, 'migrated project saves as v8');
  const tampered = JSON.parse(text); tampered.parts[0].dimensions.width = 0;
  let threw = '';
  try { parseProject(JSON.stringify(tampered)); } catch (e) { threw = (e as Error).message; }
  ok(/parts: .*width: must be greater than 0/.test(threw), `bad part in a project is refused: ${threw}`);
}

// ——— 5. transforms ———
{
  const r = readImport(tableEx);
  const parts = r.parts!;
  const top = parts.find((p) => p.id === 'top')!;
  const legs = parts.filter((p) => p.group === 'Legs');
  const topMin = meshBBox(partMesh(top)).min[1];
  ok(legs.length === 4 && legs.every((l) => near(meshBBox(partMesh(l)).max[1], topMin, 1e-3)), `tabletop sits on its legs: top-of-leg y ${meshBBox(partMesh(legs[0])).max[1].toFixed(3)} == bottom-of-top y ${topMin.toFixed(3)}`);
  ok(near(meshBBox(partMesh(top)).max[1], 720, 1e-3) && legs.every((l) => near(meshBBox(partMesh(l)).min[1], 0, 1e-3)), 'legs stand on the floor (y 0) and the top is at tableHeight 720');
  const shelf = parts.find((p) => p.id === 'shelf')!;
  const sb = meshBBox(partMesh(shelf));
  ok(near(sb.max[1] - sb.min[1], 18, 1e-3) && near(sb.max[1], 150, 1e-3) && near(sb.max[0] - sb.min[0], 860, 1e-3) && near(sb.max[2] - sb.min[2], 460, 1e-3), `extrusion rotated −90° about X lies flat: ${sb.min.map((v) => v.toFixed(1))} → ${sb.max.map((v) => v.toFixed(1))}`);
  // Parameter drives bound parts, one undo step.
  const sd = new SketchDoc();
  sd.load({ ...emptyDocument(), parts, piece: r.piece });
  ok(sd.setParameter('tableHeight', 760) === null, 'setParameter tableHeight = 760');
  const t2 = sd.state.parts!.find((p) => p.id === 'top')!, l2 = sd.state.parts!.find((p) => p.id === 'leg-fl')!;
  ok(near(partBox(t2).max.y, 760) && near(partBox(l2).max.y, partBox(t2).min.y) && near(partBox(l2).min.y, 0), 'after the change the top is at 760 and still sits on the legs');
  ok(/computed/.test(sd.setParameter('legHeight', 5) ?? ''), 'computed parameter refuses a direct value');
  sd.undo();
  ok(near(partBox(sd.state.parts!.find((p) => p.id === 'top')!).max.y, 720), 'undo parameter change');
  // Rotation conventions.
  const bar = { id: 'b', name: 'bar', kind: 'box' as const, dimensions: { width: 100, height: 10, depth: 20 }, transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 90 } } };
  const bb = partBox(bar);
  ok(near(bb.max.x - bb.min.x, 10, 1e-6) && near(bb.max.y - bb.min.y, 100, 1e-6), 'rotation z 90°: a 100-wide bar stands up');
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  const bq = partBox({ ...bar, transform: { ...bar.transform, quaternion: { x: q.x, y: q.y, z: q.z, w: q.w } } });
  ok(near(bq.max.x - bq.min.x, 100, 1e-6) && near(bq.max.y - bq.min.y, 20, 1e-6), 'quaternion wins over rotation');
  const xyz = partBox({ ...bar, transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 90, y: 0, z: 90 } } });
  // R = Rx(90)·Rz(90): width axis X → Rz → Y → Rx → Z.
  ok(near(xyz.max.z - xyz.min.z, 100, 1e-6), 'Euler XYZ order is R = Rx·Ry·Rz (three.js XYZ)');
  const cylX = partBox({ id: 'c', name: 'c', kind: 'cylinder', dimensions: { diameter: 20, length: 300, axis: 'x' }, transform: { position: { x: 0, y: 0, z: 0 } } });
  ok(near(cylX.max.x - cylX.min.x, 300, 1e-6), 'cylinder axis x');
}

// ——— 6. exports ———
for (const [name, f] of [['table', tableEx], ['chair', chairEx], ['sample', JSON.parse(read(SAMPLE))]] as const) {
  const r = readImport(f);
  const parts = r.parts!;
  ok(parts.every((p) => edgeManifold(partMesh(p)).ok), `${name}: every part mesh is watertight`);
  const items = partExportItems(parts, true);
  const perPart = items.map((it) => edgeManifold(weld(trianglesOf([it]))).ok);
  ok(perPart.every(Boolean) && trianglesOf(items).length / 9 > parts.length * 12, `${name}: STL export — each part's triangles weld into a closed manifold (${trianglesOf(items).length / 9} triangles)`);
  const step = sceneSTEP([], null, name, parts);
  const c = checkSTEP(step.text);
  ok(c.ok && step.solids === parts.length, `${name}: STEP ${step.solids} solids parse back (${c.errors.slice(0, 2).join('; ')})`);
  const o = occt.ReadStepFile(new Uint8Array(Buffer.from(step.text)), null);
  const ys = o.meshes.flatMap((m: { attributes: { position: { array: number[] } } }) => [...m.attributes.position.array].filter((_, i) => i % 3 === 2));
  const want = partsBox(parts);
  ok(o.success && o.meshes.length === parts.length && near(Math.max(...ys), want.max.y, 0.05) && near(Math.min(...ys), want.min.y, 0.05), `${name}: occt-import-js reads ${o.meshes.length} solids, height ${Math.min(...ys).toFixed(1)}…${Math.max(...ys).toFixed(1)} (Z up)`);
  const pkg = fabPackageForEditor({ ...emptyDocument(), parts, piece: r.piece }, false, { timestamp: '2026-10-11T00:00:00Z' });
  const dxfs = [...pkg.files.entries()].filter(([n]) => n.endsWith('.dxf'));
  const bad = dxfs.map(([n, b]) => [n, validateFabDXF(new TextDecoder().decode(b))] as const).filter(([, v]) => !v.ok);
  ok(dxfs.length > 0 && bad.length === 0, `${name}: ${dxfs.length} fab DXFs all valid ${JSON.stringify(bad.map(([n, v]) => [n, v.errors]))}`);
  ok(/\bmanifest\.csv$/.test([...pkg.files.keys()].join('\n').match(/\S*manifest\.csv/)?.[0] ?? ''), `${name}: manifest present`);
  if (name === 'table') {
    const legs = pkg.groups.find((g) => g.slug === 'leg');
    ok(legs?.qty === 4 && legs.category === 'wood' && legs.files.some((x) => /wood\/leg_white-oak_45\.0mm_qty4\.dxf$/.test(x)), `table: 4 identical legs grouped → ${legs?.files.join(', ')}`);
    const sh = pkg.groups.find((g) => g.slug === 'lower-shelf');
    ok(sh?.flat?.holes.length === 1 && sh.thickness === 18, 'table: extrusion shelf is a flat part with its Ø35 hole');
    ok(pkg.groups.find((g) => g.slug === 'foot-glide')?.category === 'hardware', 'table: locked metal cylinder → purchased hardware');
    ok(/edge chamfer 4 on top/.test(pkg.manifestCsv) && /NOT cut into the DXF/.test(pkg.readme), 'edges/joinery listed in the manifest + README note');
  }
  if (name === 'sample') ok(pkg.name === 'mountain-curved-hickory-chair' && /ESTIMATED/.test(pkg.readme) && pkg.groups.find((g) => g.slug === 'leg')?.qty === 4, `sample fab package ${pkg.name}: legs ×4, estimated warning in README`);
}

// ——— 7. import proxy allowlist + fetch fallback ———
{
  ok('url' in checkProxyTarget('http://localhost:3000/exports/cad/x.json') && 'url' in checkProxyTarget('http://127.0.0.1:3000/a.json'), 'proxy allows localhost and 127.0.0.1');
  for (const u of ['http://example.com/x.json', 'file:///etc/passwd', 'http://localhost.evil.com/x', 'http://user:pw@localhost/x', 'http://10.0.0.5/x', 'not a url', null]) {
    const t = checkProxyTarget(u);
    ok('error' in t, `proxy refuses ${u}: ${'error' in t ? t.error : ''}`);
  }
  const upstream = createServer((req, res) => {
    if (req.url === '/redirect') { res.statusCode = 302; res.setHeader('Location', 'http://example.com/'); return res.end(); }
    res.setHeader('Content-Type', 'application/json'); res.end(read('docs/examples/small-table.json'));
  });
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
  const port = (upstream.address() as { port: number }).port;
  const proxy = createServer((req, res) => void handleImportProxy(req, res));
  await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r));
  const pport = (proxy.address() as { port: number }).port;
  const pr = await fetch(`http://127.0.0.1:${pport}/__import?url=${encodeURIComponent(`http://127.0.0.1:${port}/t.json`)}`);
  ok(pr.ok && JSON.parse(await pr.text()).piece.id === 'example-small-table', 'proxy fetches a loopback file');
  const deny = await fetch(`http://127.0.0.1:${pport}/__import?url=${encodeURIComponent('http://example.com/')}`);
  ok(deny.status === 403 && /not allowed/.test((await deny.json()).error), 'proxy answers 403 for other hosts');
  const redir = await fetch(`http://127.0.0.1:${pport}/__import?url=${encodeURIComponent(`http://127.0.0.1:${port}/redirect`)}`);
  ok(redir.status === 502 && /redirect/.test((await redir.json()).error), 'proxy does not follow redirects');
  // Direct fetch blocked (CORS) → falls back to the proxy path.
  const calls: string[] = [];
  const fakeFetch = (async (u: string) => {
    calls.push(String(u));
    if (!String(u).startsWith('/__import')) throw new TypeError('Failed to fetch');
    return fetch(`http://127.0.0.1:${pport}${u}`);
  }) as unknown as typeof fetch;
  const got = await fetchImport(`http://127.0.0.1:${port}/t.json`, fakeFetch);
  ok(got.via === 'proxy' && calls.length === 2 && readImport(got.text).ok, `fetchImport falls back to ${calls[1]?.slice(0, 18)}…`);
  const direct = await fetchImport(`http://127.0.0.1:${port}/t.json`, fetch);
  ok(direct.via === 'direct', 'fetchImport uses the direct fetch when it works');
  upstream.close(); proxy.close();
}

console.log(fails ? `test-import: ${fails} FAILED, ${passes} passed` : `test-import: ${passes} checks passed (schema good/bad, TCF adapter, round-trip, transforms, parameters, STL/STEP/occt/fab, proxy)`);
process.exit(fails ? 1 : 0);
