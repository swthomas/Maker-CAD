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
  ok(v.ok && v.warnings.some((w) => /newer than 1\.3/.test(w.message)) && v.warnings.some((w) => w.path === 'futureField' && /ignored/.test(w.message)), 'minor bump + unknown field: accepted with warnings (forward compatible)');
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

// Gauge r125: check:protected must reject the unscrubbed originals if they
// come back, and still pass on the scrubbed copies now in the tree.
{
  const { spawnSync } = await import('node:child_process');
  const { createHash } = await import('node:crypto');
  const { mkdirSync, mkdtempSync, writeFileSync, rmSync, cpSync, existsSync, symlinkSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const sha256Git = (rev: string, file: string) => {
    const r = spawnSync('git', ['show', `${rev}:${file}`], { cwd: repo, encoding: 'buffer' });
    if (r.status !== 0) return '';
    return createHash('sha256').update(r.stdout).digest('hex');
  };
  const sha256File = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
  // Gauge r146 #1: the byte-exact lock-file hash, with the hash fields of the two lines that lock check-protected.sh and
  // this file read as 64 zeros (the guard's sed does the same). A file can't hold a hash of a list that holds a hash of
  // that file, so these two self lines stay out of the pin and are held by the per-file check instead.
  const lockFileSha = (buf: Buffer) => createHash('sha256').update(buf.toString('latin1').replace(/^[0-9a-f]{64}(  scripts\/(check-protected\.sh|test-import\.ts))$/gm, `${'0'.repeat(64)}$1`), 'latin1').digest('hex');
  // Gauge r143 #1: no flag can switch the official pins off, so synthetic fixtures run a temp copy of the guard with
  // the fixture's own pins (lock count, sorted lock-path hash, denylist hash) compiled in. The repo's guard is unchanged.
  const pinGuard = (tmp: string) => {
    const lockLines = readFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), 'utf8').split('\n').map((ln) => ln.replace(/\r/g, '').trim()).filter((ln) => ln && !ln.startsWith('#'));
    const paths = lockLines.map((ln) => ln.split(/[ \t]+/)[1] ?? '').sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const root = createHash('sha256').update(paths.join('\n') + '\n').digest('hex');
    const deny = sha256File(join(tmp, 'docs/hashes/rev7-denied.sha256'));
    const lockFile = lockFileSha(readFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256')));
    const src = read('scripts/check-protected.sh');
    const out = src.replace(/^EXPECTED_LOCK_FILES=\d+$/m, `EXPECTED_LOCK_FILES=${paths.length}`)
      .replace(/^OFFICIAL_LOCK_ROOT_SHA256=[0-9a-f]{64}$/m, `OFFICIAL_LOCK_ROOT_SHA256=${root}`)
      .replace(/^OFFICIAL_DENY_SHA256=[0-9a-f]{64}$/m, `OFFICIAL_DENY_SHA256=${deny}`)
      .replace(/^OFFICIAL_LOCK_FILE_SHA256=[0-9a-f]{64}$/m, `OFFICIAL_LOCK_FILE_SHA256=${lockFile}`);
    if (out === src && paths.length !== 346) throw new Error('pinGuard: guard constants not found');
    writeFileSync(join(tmp, 'scripts/check-protected.sh'), out);
  };
  const check = spawnSync('sh', [resolve(repo, 'scripts/check-protected.sh')], { cwd: repo, encoding: 'utf8' });
  ok(check.status === 0 && /0 of the 2/.test(check.stdout) && /2 are the scrubbed public copies/.test(check.stdout),
    `check:protected passes on the scrubbed copies (rc=${check.status} out=${(check.stdout ?? '').trim()})`);
  // Pinned inside the test so editing the hash file cannot skip restore.
  const DENIED_SAMPLE = '77825da2c590e7d52ce4d7b1901e1040146b7b899603c58a2a9f9a5e316dd546';
  const DENIED_LIVE = '02c37d1156516f7811007e4075a40a0aada7b60a47a2c0617b3cccbe99bce83f';
  const EXPECTED_LOCK_FILES = 346;
  const OFFICIAL_LOCK_ROOT_SHA256 = '9d3bf7ed51f9e538d72c25ea53dd1130c6411e39c7f7035be5d5bf478e59617e';
  const OFFICIAL_DENY_SHA256 = 'cb048ed4336a6f85fa27cf4ee8e48a6158cccb70e0d3b9c11f683d269d320a33';
  const OFFICIAL_LOCK_FILE_SHA256 = 'fca1548df8f7a3c67803a5234a1efe796e5161b37454dbcae43499787e3cdc24';
  const guardSrc = read('scripts/check-protected.sh');
  ok(!existsSync(resolve(repo, 'docs/hashes/rev7-synthetic.flag')),
    'official tree has no docs/hashes/rev7-synthetic.flag');
  ok(new RegExp(`EXPECTED_LOCK_FILES=${EXPECTED_LOCK_FILES}\\b`).test(guardSrc)
    && guardSrc.includes(`OFFICIAL_LOCK_ROOT_SHA256=${OFFICIAL_LOCK_ROOT_SHA256}`)
    && guardSrc.includes(`OFFICIAL_DENY_SHA256=${OFFICIAL_DENY_SHA256}`)
    && guardSrc.includes(`OFFICIAL_LOCK_FILE_SHA256=${OFFICIAL_LOCK_FILE_SHA256}`),
    'check-protected.sh compiles in the official lock count, root-list hash, denylist hash and lock-file hash');
  ok(lockFileSha(readFileSync(resolve(repo, 'docs/hashes/rev7-protected.sha256'))) === OFFICIAL_LOCK_FILE_SHA256,
    'r146: the official lock file matches the pinned byte-exact lock-file hash (self lines masked)');
  const lockSrc = read('docs/hashes/rev7-protected.sha256');
  const lockPaths = lockSrc.split(/\n/).filter((ln) => ln.trim() && !ln.startsWith('#')).map((ln) => ln.split(/[ \t]+/, 2)[1] ?? '');
  const rootHash = createHash('sha256').update(lockPaths.slice().sort((a, b) => a < b ? -1 : a > b ? 1 : 0).join('\n') + '\n').digest('hex');
  ok(lockPaths.length === EXPECTED_LOCK_FILES && rootHash === OFFICIAL_LOCK_ROOT_SHA256,
    `official lock lists ${EXPECTED_LOCK_FILES} files and the pinned root list (got ${lockPaths.length}, ${rootHash.slice(0, 16)})`);
  ok(sha256File(resolve(repo, 'docs/hashes/rev7-denied.sha256')) === OFFICIAL_DENY_SHA256,
    'official denylist matches the compiled-in hash');
  ok(/OK \(346 files;/.test(check.stdout ?? ''),
    'check:protected reports the official 346-file count');
  const normDenyPath = (p: string) => {
    let out = p.replace(/\r/g, '');
    while (out.includes('/./')) out = out.replace(/\/\.\//g, '/');
    while (out.includes('//')) out = out.replace(/\/\//g, '/');
    return out.replace(/^\.\//, '');
  };
  const parseDeniedList = (src: string): { denied: Map<string, string>; error: string } => {
    const denied = new Map<string, string>();
    for (const raw of src.split(/\n/)) {
      const trimmed = raw.replace(/\r/g, '').replace(/[ \t]+$/, '').trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const parts = trimmed.split(/[ \t]+/);
      const hash = parts[0] ?? '';
      const path = parts[1] ? normDenyPath(parts[1]) : '';
      if (parts.length !== 2 || !/^[0-9a-f]{64}$/.test(hash) || !path) {
        return { denied, error: `malformed denylist line: ${raw}` };
      }
      const prev = denied.get(path);
      if (prev && prev !== hash) return { denied, error: `conflicting denylist entries: ${path}` };
      denied.set(path, hash);
    }
    return { denied, error: '' };
  };
  const denySrc = read('docs/hashes/rev7-denied.sha256');
  const parsed = parseDeniedList(denySrc);
  ok(!parsed.error, `rev7-denied.sha256 parses cleanly (${parsed.error || 'ok'})`);
  const denied = parsed.denied;
  const origSample = denied.get('media/import-sample.json') ?? '';
  const origLive = denied.get('media/import-live-table.json') ?? '';
  ok(origSample === DENIED_SAMPLE && origLive === DENIED_LIVE,
    'rev7-denied.sha256 still lists the pinned original hashes');
  ok(sha256File(resolve(repo, 'media/import-sample.json')) !== DENIED_SAMPLE
    && sha256File(resolve(repo, 'media/import-live-table.json')) !== DENIED_LIVE,
    'working-tree sample files are not the denylisted originals');
  // Detect the commit in this tree's git object store (not by comparing
  // possibly-edited pin constants to the blob). Hash the e0f642f blobs in
  // memory only — never write the original sample files to disk (r135 M6).
  const typ = spawnSync('git', ['cat-file', '-t', 'e0f642f'], { cwd: repo, encoding: 'utf8' });
  const haveCommit = typ.status === 0 && typ.stdout.trim() === 'commit';
  if (!haveCommit) {
    ok(false, 'cannot verify denied originals: e0f642f is not in this tree\'s git history');
  } else {
    const gitSample = sha256Git('e0f642f', 'media/import-sample.json');
    const gitLive = sha256Git('e0f642f', 'media/import-live-table.json');
    ok(!!gitSample && !!gitLive,
      `e0f642f blobs are readable (sample=${gitSample.slice(0, 8) || 'missing'} live=${gitLive.slice(0, 8) || 'missing'})`);
    ok(gitSample === DENIED_SAMPLE && gitLive === DENIED_LIVE,
      gitSample === DENIED_SAMPLE && gitLive === DENIED_LIVE
        ? 'pinned hashes match the e0f642f blobs'
        : 'pinned hashes differ from e0f642f');
  }
  // Prove check:protected\'s denylist with synthetic fixtures only (no original bytes).
  {
    const tmp = mkdtempSync(join(tmpdir(), 'prot-deny-synth-'));
    try {
      mkdirSync(join(tmp, 'scripts'), { recursive: true });
      mkdirSync(join(tmp, 'docs/hashes'), { recursive: true });
      mkdirSync(join(tmp, 'media'), { recursive: true });
      cpSync(resolve(repo, 'scripts/check-protected.sh'), join(tmp, 'scripts/check-protected.sh'));
      const synthSample = 'synthetic-denied-sample\n';
      const synthLive = 'synthetic-denied-live\n';
      const hSample = createHash('sha256').update(synthSample).digest('hex');
      const hLive = createHash('sha256').update(synthLive).digest('hex');
      const hOtherSample = createHash('sha256').update('locked-but-not-used\n').digest('hex');
      const hOtherLive = createHash('sha256').update('locked-but-not-used-live\n').digest('hex');
      writeFileSync(join(tmp, 'media/import-sample.json'), synthSample);
      writeFileSync(join(tmp, 'media/import-live-table.json'), synthLive);
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'),
        `${hOtherSample}  media/import-sample.json\n${hOtherLive}  media/import-live-table.json\n`);
      writeFileSync(join(tmp, 'docs/hashes/rev7-denied.sha256'),
        `${hSample}  media/import-sample.json\n${hLive}  media/import-live-table.json\n`);
      writeFileSync(join(tmp, 'docs/hashes/rev7-scrubbed.sha256'), '');
      pinGuard(tmp);
      const restored = spawnSync('sh', [join(tmp, 'scripts/check-protected.sh')], { cwd: tmp, encoding: 'utf8' });
      const out = `${restored.stdout ?? ''}${restored.stderr ?? ''}`;
      ok(restored.status !== 0 && /unscrubbed original is denylisted/.test(out)
        && /import-sample\.json/.test(out) && /import-live-table\.json/.test(out),
        `check:protected rejects synthetic denylisted files (rc=${restored.status} out=${out.trim().slice(0, 240)})`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  // r135 M7: denylist input is normalised; malformed lines fail.
  {
    const h = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const crlf = parseDeniedList(`${h}  media/import-sample.json\r\n`);
    ok(!crlf.error && crlf.denied.get('media/import-sample.json') === h,
      'r135 M7: CRLF denylist lines still parse');
    const trail = parseDeniedList(`${h}  media/import-sample.json   \n`);
    ok(!trail.error && trail.denied.get('media/import-sample.json') === h,
      'r135 M7: trailing space on a denylist line is ignored');
    const dot = parseDeniedList(`${h}  media/./import-sample.json\n`);
    ok(!dot.error && dot.denied.get('media/import-sample.json') === h,
      'r135 M7: media/./x.json is normalised to media/x.json');
    const dup = parseDeniedList(`${h}  media/import-sample.json\n${h}  media/import-sample.json\n`);
    ok(!dup.error && dup.denied.get('media/import-sample.json') === h,
      'r135 M7: identical duplicate denylist lines are accepted');
    const conflict = parseDeniedList(`${h}  media/import-sample.json\n${'b'.repeat(64)}  media/import-sample.json\n`);
    ok(!!conflict.error && /conflicting/.test(conflict.error),
      'r135 M7: conflicting duplicate denylist paths fail');
    const bad = parseDeniedList('not-a-hash  media/import-sample.json\n');
    ok(!!bad.error && /malformed/.test(bad.error),
      'r135 M7: a malformed denylist line fails');
    const tmp = mkdtempSync(join(tmpdir(), 'prot-deny-norm-'));
    try {
      mkdirSync(join(tmp, 'scripts'), { recursive: true });
      mkdirSync(join(tmp, 'docs/hashes'), { recursive: true });
      mkdirSync(join(tmp, 'media'), { recursive: true });
      cpSync(resolve(repo, 'scripts/check-protected.sh'), join(tmp, 'scripts/check-protected.sh'));
      const body = 'synthetic-denied-sample\n';
      const hb = createHash('sha256').update(body).digest('hex');
      const hLock = createHash('sha256').update('locked-unused\n').digest('hex');
      writeFileSync(join(tmp, 'media/import-sample.json'), body);
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), `${hLock}  media/import-sample.json\n`);
      writeFileSync(join(tmp, 'docs/hashes/rev7-denied.sha256'),
        `${hb}  media/./import-sample.json\r\n${hb}  media/import-sample.json   \r\n`);
      writeFileSync(join(tmp, 'docs/hashes/rev7-scrubbed.sha256'), '');
      pinGuard(tmp);
      const run = spawnSync('sh', [join(tmp, 'scripts/check-protected.sh')], { cwd: tmp, encoding: 'utf8' });
      const out = `${run.stdout ?? ''}${run.stderr ?? ''}`;
      ok(run.status !== 0 && /unscrubbed original is denylisted/.test(out),
        `r135 M7: check:protected honours CRLF, trailing space and media/./ paths (rc=${run.status} out=${out.trim().slice(0, 200)})`);
      writeFileSync(join(tmp, 'docs/hashes/rev7-denied.sha256'), 'not-a-hash  media/import-sample.json\n');
      const badRun = spawnSync('sh', [join(tmp, 'scripts/check-protected.sh')], { cwd: tmp, encoding: 'utf8' });
      const badOut = `${badRun.stdout ?? ''}${badRun.stderr ?? ''}`;
      ok(badRun.status !== 0 && /malformed denylist line/.test(badOut),
        `r135 M7: check:protected fails a malformed denylist (rc=${badRun.status} out=${badOut.trim().slice(0, 200)})`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  // r138: official pins catch a short lock, a deleted lock line, and a
  // denylist edit that also updates the denylist's own lock line. Path
  // rejects cover ../, Media/, the * marker and absolute paths.
  {
    const tmp = mkdtempSync(join(tmpdir(), 'prot-r138-pins-'));
    try {
      mkdirSync(join(tmp, 'scripts'), { recursive: true });
      mkdirSync(join(tmp, 'docs/hashes'), { recursive: true });
      mkdirSync(join(tmp, 'media'), { recursive: true });
      cpSync(resolve(repo, 'scripts/check-protected.sh'), join(tmp, 'scripts/check-protected.sh'));
      const body = 'synthetic-locked\n';
      const hb = createHash('sha256').update(body).digest('hex');
      writeFileSync(join(tmp, 'media/import-sample.json'), body);
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), `${hb}  media/import-sample.json\n`);
      writeFileSync(join(tmp, 'docs/hashes/rev7-denied.sha256'), '');
      writeFileSync(join(tmp, 'docs/hashes/rev7-scrubbed.sha256'), '');
      const shortRun = spawnSync('sh', [join(tmp, 'scripts/check-protected.sh')], { cwd: tmp, encoding: 'utf8' });
      const shortOut = `${shortRun.stdout ?? ''}${shortRun.stderr ?? ''}`;
      ok(shortRun.status !== 0 && /lock file count/.test(shortOut),
        `r138: a 1-file lock without the synthetic flag fails the official count (rc=${shortRun.status} out=${shortOut.trim().slice(0, 200)})`);

      // Official lock path list with one line deleted (no fixture files needed:
      // the count pin fails first).
      const officialLock = read('docs/hashes/rev7-protected.sha256');
      const officialLines = officialLock.split('\n').filter((ln) => ln.trim() && !ln.startsWith('#'));
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), officialLines.slice(1).join('\n') + '\n');
      cpSync(resolve(repo, 'docs/hashes/rev7-denied.sha256'), join(tmp, 'docs/hashes/rev7-denied.sha256'));
      const delRun = spawnSync('sh', [join(tmp, 'scripts/check-protected.sh')], { cwd: tmp, encoding: 'utf8' });
      const delOut = `${delRun.stdout ?? ''}${delRun.stderr ?? ''}`;
      ok(delRun.status !== 0 && (/lock file count/.test(delOut) || /root list hash/.test(delOut)),
        `r138: deleting a lock line fails the official pin (rc=${delRun.status} out=${delOut.trim().slice(0, 200)})`);

      // Edit the denylist and also update its lock line; compiled-in deny hash still fails.
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), officialLock);
      writeFileSync(join(tmp, 'docs/hashes/rev7-denied.sha256'), '# edited\n');
      const newDenyHash = createHash('sha256').update('# edited\n').digest('hex');
      const patchedLock = officialLock.replace(
        /^[0-9a-f]{64}  docs\/hashes\/rev7-denied\.sha256$/m,
        `${newDenyHash}  docs/hashes/rev7-denied.sha256`,
      );
      ok(patchedLock !== officialLock, 'r138: denylist lock line was rewritten in the fixture');
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), patchedLock);
      const denyEdit = spawnSync('sh', [join(tmp, 'scripts/check-protected.sh')], { cwd: tmp, encoding: 'utf8' });
      const denyOut = `${denyEdit.stdout ?? ''}${denyEdit.stderr ?? ''}`;
      ok(denyEdit.status !== 0 && /denylist hash mismatch/.test(denyOut),
        `r138: editing the denylist plus its lock line still fails (rc=${denyEdit.status} out=${denyOut.trim().slice(0, 200)})`);

      writeFileSync(join(tmp, 'docs/hashes/rev7-denied.sha256'), '');
      const badPaths: [string, string, RegExp][] = [
        [`${hb}  ../media/import-sample.json\n`, '../', /illegal lock path/],
        [`${hb}  /tmp/import-sample.json\n`, 'absolute', /illegal lock path/],
        [`${hb} *media/import-sample.json\n`, '* marker', /lock \* marker/],
        [`${hb}  Media/import-sample.json\n`, 'Media/', /illegal lock path/],
      ];
      for (const [line, label, re] of badPaths) {
        writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), line);
        const run = spawnSync('sh', [join(tmp, 'scripts/check-protected.sh')], { cwd: tmp, encoding: 'utf8' });
        const out = `${run.stdout ?? ''}${run.stderr ?? ''}`;
        ok(run.status !== 0 && re.test(out),
          `r138: check:protected rejects ${label} (rc=${run.status} out=${out.trim().slice(0, 180)})`);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  // Gauge r143 #1: a rev7-synthetic.flag (file, link or directory) fails check:protected; it never switches the pins off.
  // F1 flag on the official lists; F2 deny file edited plus its lock line; F3 lock lines deleted. Synthetic temp tree:
  // only the hash lists and the guard are copied (no sample file).
  {
    const tmp = mkdtempSync(join(tmpdir(), 'prot-r143-flag-'));
    try {
      mkdirSync(join(tmp, 'scripts'), { recursive: true });
      mkdirSync(join(tmp, 'docs/hashes'), { recursive: true });
      cpSync(resolve(repo, 'scripts/check-protected.sh'), join(tmp, 'scripts/check-protected.sh'));
      const officialLock = read('docs/hashes/rev7-protected.sha256');
      const officialDeny = read('docs/hashes/rev7-denied.sha256');
      const flagPath = join(tmp, 'docs/hashes/rev7-synthetic.flag');
      const runIt = () => { const r = spawnSync('sh', [join(tmp, 'scripts/check-protected.sh')], { cwd: tmp, encoding: 'utf8' }); return { rc: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` }; };
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), officialLock);
      writeFileSync(join(tmp, 'docs/hashes/rev7-denied.sha256'), officialDeny);
      writeFileSync(join(tmp, 'docs/hashes/rev7-scrubbed.sha256'), '');
      writeFileSync(flagPath, 'synthetic fixtures only\n');
      const f1 = runIt();
      ok(f1.rc !== 0 && /rev7-synthetic\.flag is present/.test(f1.out), `r143 F1: the flag alone fails check:protected (rc=${f1.rc} out=${f1.out.trim().slice(0, 160)})`);
      const editedDeny = officialDeny.replace('media/import-sample.json', 'media/import-sample-renamed.json');
      writeFileSync(join(tmp, 'docs/hashes/rev7-denied.sha256'), editedDeny);
      const newDeny = createHash('sha256').update(editedDeny).digest('hex');
      const patched = officialLock.replace(/^[0-9a-f]{64}  docs\/hashes\/rev7-denied\.sha256$/m, `${newDeny}  docs/hashes/rev7-denied.sha256`);
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), patched);
      const f2 = runIt();
      ok(editedDeny !== officialDeny && patched !== officialLock && f2.rc !== 0 && /rev7-synthetic\.flag is present/.test(f2.out),
        `r143 F2: flag + deny file edited + its lock line updated fails (rc=${f2.rc} out=${f2.out.trim().slice(0, 160)})`);
      const dropped = officialLock.split('\n').filter((ln) => !/  (docs\/hashes\/rev7-denied\.sha256|media\/import-sample\.json)$/.test(ln)).join('\n');
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), dropped);
      writeFileSync(join(tmp, 'docs/hashes/rev7-denied.sha256'), officialDeny);
      const f3 = runIt();
      ok(dropped.split('\n').filter((ln) => ln.trim()).length === EXPECTED_LOCK_FILES - 2 && f3.rc !== 0 && /rev7-synthetic\.flag is present/.test(f3.out),
        `r143 F3: flag + 2 lock lines deleted fails (rc=${f3.rc} out=${f3.out.trim().slice(0, 160)})`);
      // the same F2 / F3 trees without the flag still fail on the official pins
      rmSync(flagPath, { force: true });
      const n3 = runIt();
      ok(n3.rc !== 0 && /lock file count is 344/.test(n3.out), `r143 N3: without the flag, 2 deleted lock lines fail the count (rc=${n3.rc} out=${n3.out.trim().slice(0, 160)})`);
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), patched); writeFileSync(join(tmp, 'docs/hashes/rev7-denied.sha256'), editedDeny);
      const n2 = runIt();
      ok(n2.rc !== 0 && /denylist hash mismatch/.test(n2.out), `r143 N2: without the flag, deny edit + lock line fails the deny pin (rc=${n2.rc} out=${n2.out.trim().slice(0, 160)})`);
      // a directory or a dangling symlink at the flag path fails too
      mkdirSync(flagPath); const d = runIt(); rmSync(flagPath, { recursive: true, force: true });
      symlinkSync(join(tmp, 'nowhere'), flagPath); const l = runIt(); rmSync(flagPath, { force: true });
      ok(d.rc !== 0 && /rev7-synthetic\.flag is present/.test(d.out) && l.rc !== 0 && /rev7-synthetic\.flag is present/.test(l.out),
        `r143: a directory or a dangling symlink at the flag path fails (rc ${d.rc} / ${l.rc})`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  // Gauge r146 #1: editing a protected file together with its own lock line, or a whitespace-only lock edit, fails the
  // lock-file pin; an untouched tree passes. Synthetic temp trees only: made-up file bodies, and the official hash lists
  // read from the repo (no protected or sample file is copied).
  {
    const tmp = mkdtempSync(join(tmpdir(), 'prot-r146-lockpin-'));
    try {
      mkdirSync(join(tmp, 'scripts'), { recursive: true });
      mkdirSync(join(tmp, 'docs/hashes'), { recursive: true });
      mkdirSync(join(tmp, 'src/fab'), { recursive: true });
      mkdirSync(join(tmp, 'media'), { recursive: true });
      const runIt = () => { const r = spawnSync('sh', [join(tmp, 'scripts/check-protected.sh')], { cwd: tmp, encoding: 'utf8' }); return { rc: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }; };
      const h = (b: string) => createHash('sha256').update(b).digest('hex');
      const fab = 'export const synthetic = 1;\n', med = '{"synthetic":true}\n';
      writeFileSync(join(tmp, 'src/fab/synthetic.ts'), fab);
      writeFileSync(join(tmp, 'media/synthetic.json'), med);
      const lock0 = `${h(fab)}  src/fab/synthetic.ts\n${h(med)}  media/synthetic.json\n`;
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), lock0);
      writeFileSync(join(tmp, 'docs/hashes/rev7-denied.sha256'), '');
      writeFileSync(join(tmp, 'docs/hashes/rev7-scrubbed.sha256'), '');
      cpSync(resolve(repo, 'scripts/check-protected.sh'), join(tmp, 'scripts/check-protected.sh'));
      pinGuard(tmp); // the fixture's own pins, the untouched lock included
      const u = runIt();
      ok(u.rc === 0 && /OK \(2 files;/.test(u.out), `r146 U: an untouched synthetic tree passes with its pinned lock-file hash (rc=${u.rc} out=${u.out.slice(0, 160)})`);
      const fab1 = `${fab}// appended\n`;
      writeFileSync(join(tmp, 'src/fab/synthetic.ts'), fab1);
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), lock0.replace(h(fab), h(fab1)));
      const b1 = runIt();
      ok(b1.rc !== 0 && /lock file hash mismatch/.test(b1.out), `r146 B1: a protected file edited plus its own lock line fails (rc=${b1.rc} out=${b1.out.slice(0, 160)})`);
      writeFileSync(join(tmp, 'src/fab/synthetic.ts'), fab);
      for (const [label, lock] of [['trailing space', lock0.replace('\n', ' \n')], ['tab separator', lock0.replace('  src/', '\tsrc/')], ['CRLF', lock0.replace(/\n/g, '\r\n')], ['blank line', `${lock0}\n`]] as const) {
        writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), lock);
        const r = runIt();
        ok(lock !== lock0 && r.rc !== 0 && /lock file hash mismatch/.test(r.out), `r146 B2: a whitespace-only lock edit (${label}) fails (rc=${r.rc} out=${r.out.slice(0, 160)})`);
      }
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), lock0);
      const back = runIt();
      ok(back.rc === 0, `r146 U2: restoring the lock bytes passes again (rc=${back.rc})`);
      // the official pins, on the official lists (temp copies of the two hash lists and the repo's guard; no other file)
      cpSync(resolve(repo, 'scripts/check-protected.sh'), join(tmp, 'scripts/check-protected.sh'));
      const officialLock = read('docs/hashes/rev7-protected.sha256');
      writeFileSync(join(tmp, 'docs/hashes/rev7-denied.sha256'), read('docs/hashes/rev7-denied.sha256'));
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), officialLock);
      const o = runIt();
      ok(o.rc !== 0 && !/lock file hash mismatch|count|root list|denylist hash/.test(o.out) && /^FAILED: /m.test(o.out),
        `r146 O: the untouched official lock passes every pin (the temp tree then fails only on its missing files: ${o.out.split('\n')[0].slice(0, 80)})`);
      const recl = officialLock.replace(/^[0-9a-f]{64}(  src\/fab\/recliner\.ts)$/m, `${h('synthetic recliner edit\n')}$1`);
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), recl);
      const ob1 = runIt();
      ok(recl !== officialLock && ob1.rc !== 0 && /lock file hash mismatch/.test(ob1.out), `r146 OB1: the official lock with src/fab/recliner.ts's line rewritten fails the pin (rc=${ob1.rc} out=${ob1.out.slice(0, 120)})`);
      const ws = officialLock.replace(/\n/, ' \n');
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), ws);
      const ob2 = runIt();
      ok(ws !== officialLock && ob2.rc !== 0 && /lock file hash mismatch/.test(ob2.out), `r146 OB2: one trailing space in the official lock fails the pin (rc=${ob2.rc} out=${ob2.out.slice(0, 120)})`);
      const self = officialLock.replace(/^[0-9a-f]{64}(  scripts\/test-import\.ts)$/m, `${'f'.repeat(64)}$1`);
      writeFileSync(join(tmp, 'docs/hashes/rev7-protected.sha256'), self);
      const os = runIt();
      ok(self !== officialLock && !/lock file hash mismatch/.test(os.out) && os.rc !== 0, `r146 S: only the two self lines' hash fields are outside the pin (the per-file check holds them; rc=${os.rc})`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
}

console.log(fails ? `test-import: ${fails} FAILED, ${passes} passed` : `test-import: ${passes} checks passed (schema good/bad, TCF adapter, round-trip, transforms, parameters, STL/STEP/occt/fab, proxy)`);
process.exit(fails ? 1 : 0);
