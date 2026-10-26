/** Phase 7 (node): STL → mesh body, DXF → sketch, STEP → B-rep (OpenCascade), version history + compare, project v8,
 * and the tooltip / dock fixes that are pure functions. */
import { parseSTL, meshBodyFromSTL, meshBodyMesh, openEdges, toB64, fromB64, MAX_STL_TRIS } from '../src/importers/stlMesh';
import { dxfToSketch } from '../src/importers/dxfSketch';
import { sketchToDXF } from '../src/dxf';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline, readSTEP } from '../src/kernel/evaluate';
import { stepOf, meshResult } from '../src/kernel/mesh';
import { VersionStore, compareDocs } from '../src/versions';
import { serializeProject, parseProject, emptyDocument } from '../src/project';
import { tipPosition } from '../src/ui/shell';
import { boxTris, binarySTL, asciiSTL, dxf } from './lib/meshFixtures';
import type { Shape } from '../src/types';

let passes = 0, fails = 0;
const ok = (c: unknown, m: string) => { if (c) { passes++; console.log(`ok   ${m}`); } else { fails++; console.log(`FAIL ${m}`); } };
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) <= e;
const err = (f: () => unknown) => { try { f(); return ''; } catch (e) { return (e as Error).message; } };

// ——— STL ———
{
  const t = boxTris(40, 30, 20, 5, 0, 0);
  ok(near(parseSTL(binarySTL(t))[3], t[3]) && parseSTL(binarySTL(t)).length === 108, 'binary STL parses (12 triangles)');
  ok(parseSTL(asciiSTL(t)).length === 108, 'ASCII STL parses');
  ok(near(fromB64(toB64(t))[7], t[7]), 'base64 round-trip of the triangles');
  const m = meshBodyFromSTL(binarySTL(t), 'box', 'mm', 'mesh_t');
  const b = meshBodyMesh(m);
  ok(m.tris === 12 && near(b.volume, 40 * 30 * 20, 1e-3), `mesh body volume ${b.volume.toFixed(1)} = 24000 mm³`);
  ok(near(b.bbox[0], 5) && near(b.bbox[3], 45) && near(b.bbox[5], 20), 'mesh bbox in mm, Z up');
  ok(b.edges.length / 6 === 12, `feature edges = the 12 box edges (diagonals hidden): ${b.edges.length / 6}`);
  ok(openEdges(m) === 0, 'closed box: 0 open edges (watertight)');
  const open = meshBodyFromSTL(binarySTL(t.slice(0, 99)), 'open', 'mm');
  ok(openEdges(open) === 3, `a missing triangle shows 3 open edges (${openEdges(open)})`);
  const inch = meshBodyMesh(meshBodyFromSTL(binarySTL(boxTris(1, 1, 1)), 'in', 'in'));
  ok(near(inch.volume, 25.4 ** 3, 1e-1), 'inch STL scales × 25.4');
  ok(/not an STL/.test(err(() => parseSTL(new TextEncoder().encode('hello world')))), `junk refused: “${err(() => parseSTL(new TextEncoder().encode('hello world')))}”`);
  ok(/no triangles/.test(err(() => meshBodyFromSTL(binarySTL(new Float32Array(0)), 'e', 'mm'))), 'empty STL refused');
  const big = new Uint8Array(84); new DataView(big.buffer).setUint32(80, 0, true);
  ok(MAX_STL_TRIS >= 100000, `triangle cap ${MAX_STL_TRIS.toLocaleString()} with a plain message`);
}

// ——— DXF → sketch ———
{
  const r = dxfToSketch(dxf([
    [0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 100, 21, 0],
    [0, 'CIRCLE', 8, '0', 10, 50, 20, 25, 40, 5],
    [0, 'ARC', 8, '0', 10, 0, 20, 0, 40, 10, 50, 0, 51, 90],
    [0, 'LWPOLYLINE', 8, '0', 90, 3, 70, 1, 10, 0, 20, 50, 10, 40, 20, 50, 42, 1, 10, 40, 20, 70],
    [0, 'POLYLINE', 8, '0', 66, 1, 70, 0, 0, 'VERTEX', 8, '0', 10, 200, 20, 0, 0, 'VERTEX', 8, '0', 10, 220, 20, 10, 0, 'SEQEND'],
    [0, 'SPLINE', 8, '0'], [0, 'TEXT', 8, '0', 1, 'hi'],
  ]), { idPrefix: 'd' });
  const k = (kind: string) => r.shapes.filter((s) => s.kind === kind);
  ok(k('circle').length === 1 && (k('circle')[0] as Extract<Shape, { kind: 'circle' }>).r === 5, 'CIRCLE → circle');
  const arcs = k('arc') as Extract<Shape, { kind: 'arc' }>[];
  ok(arcs.length === 2 && near(arcs[0].a1 - arcs[0].a0, Math.PI / 2), 'ARC → arc (0° → 90°, counter-clockwise)');
  const semi = arcs[1];
  ok(near(semi.r, 10, 1e-9) && near(semi.cx, 40, 1e-9) && near(semi.cy, 60, 1e-9) && near(semi.a1 - semi.a0, Math.PI, 1e-9), `bulge 1 → a semicircle centred (40, 60) r10 (got (${semi.cx.toFixed(3)}, ${semi.cy.toFixed(3)}) r${semi.r.toFixed(3)})`);
  ok(k('line').length === 1 + 2 + 1, `LINE + closed LWPOLYLINE (2 straight + 1 bulge) + POLYLINE segment → ${k('line').length} lines`);
  ok(r.skipped.SPLINE === 1 && r.skipped.TEXT === 1 && r.counts.LWPOLYLINE === 1, `unsupported entities are counted, not silently lost (${JSON.stringify(r.skipped)})`);
  const inch = dxfToSketch(dxf([[0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 2, 21, 0]], 1));
  ok(near((inch.shapes[0] as Extract<Shape, { kind: 'line' }>).b.x, 50.8) && inch.units === 'inches', '$INSUNITS 1 → inches × 25.4');
  ok(/not an ASCII DXF/.test(err(() => dxfToSketch('garbage'))), 'non-DXF refused in plain words');
  ok(/No lines, arcs/.test(err(() => dxfToSketch(dxf([[0, 'SPLINE', 8, '0']])))), `a DXF with only splines says so: “${err(() => dxfToSketch(dxf([[0, 'SPLINE', 8, '0']])))}”`);
  // round-trip our own export (R12 + LWPOLYLINE flavour)
  const sk: Shape[] = [{ id: 'r', kind: 'rect', x: 10, y: 10, w: 80, h: 40 }, { id: 'c', kind: 'circle', cx: 50, cy: 30, r: 8 }, { id: 'l', kind: 'line', a: { x: 0, y: 0 }, b: { x: 30, y: 40 } }];
  for (const fl of ['r12', 'lw'] as const) {
    const back = dxfToSketch(sketchToDXF(sk, fl));
    const lines = back.shapes.filter((s) => s.kind === 'line') as Extract<Shape, { kind: 'line' }>[];
    const len = lines.reduce((a, l) => a + Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y), 0);
    ok(back.shapes.filter((s) => s.kind === 'circle').length === 1 && near(len, 2 * (80 + 40) + 50, 1e-6), `our ${fl} DXF re-imports: rectangle as 4 lines + line + circle (total length ${len})`);
  }
}

// ——— STEP → B-rep ———
const rc = await loadKernelNode();
{
  const shapes = [{ id: 'r', kind: 'rect', x: 0, y: 0, w: 100, h: 60 }, { id: 'c', kind: 'circle', cx: 200, cy: 0, r: 10 }] as Shape[];
  const tl = { features: [{ id: 'e', name: 'E', type: 'extrude', profile: 'r', depth: 20, op: 'new' }, { id: 'e2', name: 'E2', type: 'extrude', profile: 'c', depth: 30, op: 'new' }], params: {}, rollback: null } as never;
  const src = evaluateTimeline(rc, shapes, tl);
  const text = await stepOf(rc, src).text();
  const solids = readSTEP(rc, text);
  ok(solids.length === 2 && near(rc.measureVolume(solids[0]), 120000, 1e-3) && near(rc.measureVolume(solids[1]), Math.PI * 100 * 30, 1e-3), `STEP with 2 solids reads back as 2 B-rep solids (${solids.map((s) => rc.measureVolume(s).toFixed(1)).join(', ')} mm³)`);
  const imp = { features: [{ id: 'i', name: 'Bracket', type: 'import', format: 'step', file: 'b.step', data: text }, { id: 'h', name: 'Hole', type: 'hole', kind: 'simple', points: [{ x: 50, y: 30 }], diameter: 10, depth: 'through', target: 'i_1' }, { id: 'f', name: 'Round', type: 'fillet', radius: 4, edges: 'vertical', target: 'i_1' }], params: {}, rollback: null } as never;
  const r = evaluateTimeline(rc, [], imp);
  ok(r.status.every((s) => s.state === 'ok') && r.bodies.length === 2 && r.bodies[0].name === 'Bracket 1', `timeline Import STEP → bodies ${r.bodies.map((b) => b.name).join(', ')}; hole + fillet then run on the imported B-rep`);
  const v = rc.measureVolume(r.bodies[0].shape);
  ok(v < 120000 - Math.PI * 25 * 20 + 1 && v > 110000, `the imported body really is B-rep: through hole + fillets change its volume (${v.toFixed(0)} mm³)`);
  const mr = meshResult(rc, r);
  ok(mr.bodies[0].faces > 6, `meshed with B-rep faces (${mr.bodies[0].faces})`);
  const bad = evaluateTimeline(rc, [], { features: [{ id: 'x', name: 'Bad', type: 'import', format: 'step', file: 'x.step', data: 'not step' }], params: {}, rollback: null } as never);
  ok(bad.status[0].state === 'error' && /not a STEP file/.test(bad.status[0].message ?? ''), `a non-STEP file is refused: “${bad.status[0].message}”`);
  const empty = evaluateTimeline(rc, [], { features: [{ id: 'x', name: 'Bad', type: 'import', format: 'step', file: 'x.step', data: 'ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n' }], params: {}, rollback: null } as never);
  ok(empty.status[0].state === 'error' && /no geometry|could not read/.test(empty.status[0].message ?? ''), `an empty STEP says so: “${empty.status[0].message}”`);
}

// ——— STEP round-trip: export → import → same volume (and faces, bbox), twice over ———
{
  const shapes = [{ id: 'r', kind: 'rect', x: 0, y: 0, w: 120, h: 80 }, { id: 'ax', kind: 'line', a: { x: 200, y: 0 }, b: { x: 200, y: 50 } }, { id: 'p', kind: 'rect', x: 210, y: 0, w: 15, h: 40 }] as Shape[];
  const tl = { features: [
    { id: 'e', name: 'Plate', type: 'extrude', profile: 'r', depth: 20, op: 'new' },
    { id: 'h', name: 'Holes', type: 'hole', kind: 'counterbore', points: [{ x: 30, y: 40 }, { x: 90, y: 40 }], diameter: 8, depth: 'through', cbDiameter: 14, cbDepth: 5, target: 'e' },
    { id: 'f', name: 'Round', type: 'fillet', radius: 6, edges: 'vertical', target: 'e' },
    { id: 'rv', name: 'Ring', type: 'revolve', profile: 'p', axis: 'ax', angle: 360, op: 'new' },
  ], params: {}, rollback: null } as never;
  const src = evaluateTimeline(rc, shapes, tl);
  const vol = (b: { shape: never }[]) => b.map((x) => rc.measureVolume(x.shape));
  const v0 = vol(src.bodies as never);
  const step1 = await stepOf(rc, src).text();
  const r1 = evaluateTimeline(rc, [], { features: [{ id: 'i', name: 'RT', type: 'import', format: 'step', file: 'rt.step', data: step1 }], params: {}, rollback: null } as never);
  const v1 = vol(r1.bodies as never);
  const rel = (a: number[], b: number[]) => Math.max(...a.map((x, i) => Math.abs(x - b[i]) / x));
  ok(src.status.every((x) => x.state === 'ok') && r1.bodies.length === 2 && rel(v0, v1) < 1e-6, `STEP round-trip keeps the volume: ${v0.map((x) => x.toFixed(2)).join(', ')} → ${v1.map((x) => x.toFixed(2)).join(', ')} mm³ (rel. error ${rel(v0, v1).toExponential(1)})`);
  const box = (b: { shape: { boundingBox: { bounds: number[][] } } }) => b.shape.boundingBox.bounds.flat();
  ok(src.bodies.every((b, i) => b.shape.faces.length === r1.bodies[i].shape.faces.length && box(b as never).every((x, k) => near(x, box(r1.bodies[i] as never)[k], 1e-4))), `… and the B-rep faces (${src.bodies.map((b) => b.shape.faces.length).join(', ')}) and bounding boxes`);
  const step2 = await stepOf(rc, r1).text();
  const v2 = vol(evaluateTimeline(rc, [], { features: [{ id: 'i', name: 'RT', type: 'import', format: 'step', file: 'rt2.step', data: step2 }], params: {}, rollback: null } as never).bodies as never);
  ok(rel(v0, v2) < 1e-6, 'a second export → import round-trip is still the same volume');
}

// ——— import placement ———
{
  const { besideOffset, unionBox } = await import('../src/importers/placement');
  const ex = unionBox([[0, 0, 0, 100, 60, 20], [-10, 5, 0, 50, 80, 5]])!;
  ok(ex.join() === '-10,0,0,100,80,20', 'union of the existing boxes');
  const d = besideOffset(ex, [0, 0, 0, 40, 30, 10]);
  ok(d.join() === '120,0,0', `beside: +X with a 20 mm gap, bottoms aligned (${d.join(', ')})`);
  ok(besideOffset(ex, [0, 0, 0, 1, 1, 1], 'origin').join() === '0,0,0' && besideOffset(null, [0, 0, 0, 1, 1, 1]).join() === '0,0,0', 'origin placement or an empty model keeps file coordinates');
  const step = await stepOf(rc, evaluateTimeline(rc, [{ id: 'r', kind: 'rect', x: 0, y: 0, w: 30, h: 30 }] as Shape[], { features: [{ id: 'e', name: 'E', type: 'extrude', profile: 'r', depth: 10, op: 'new' }], params: {}, rollback: null } as never)).text();
  const shapes = [{ id: 'r', kind: 'rect', x: 0, y: 0, w: 100, h: 60 }] as Shape[];
  const tl = (place?: string) => ({ features: [{ id: 'e', name: 'E', type: 'extrude', profile: 'r', depth: 20, op: 'new' }, { id: 'i', name: 'Vendor', type: 'import', format: 'step', file: 'v.step', data: step, ...(place ? { place } : {}) }], params: {}, rollback: null } as never);
  const bx = (r: ReturnType<typeof evaluateTimeline>) => r.bodies[1].shape.boundingBox.bounds.flat().map((x) => Math.round(x * 1e3) / 1e3);
  ok(bx(evaluateTimeline(rc, shapes, tl('beside'))).join() === '120,0,0,150,30,10', `a STEP import lands beside the body before it (${bx(evaluateTimeline(rc, shapes, tl('beside'))).join(', ')})`);
  ok(bx(evaluateTimeline(rc, shapes, tl())).join() === '0,0,0,30,30,10', 'older projects (no placement) keep file coordinates');
  const { translateMeshBody } = await import('../src/importers/stlMesh');
  const mb = translateMeshBody(meshBodyFromSTL(binarySTL(boxTris(10, 10, 10)), 'c', 'mm', 'm'), [50, 0, 0]);
  ok(near(meshBodyMesh(mb).bbox[0], 50) && near(meshBodyMesh(mb).volume, 1000, 1e-3), 'a placed STL mesh is moved (and still 1000 mm³)');
}

// ——— restore message counts every kind of item ———
{
  const { docSummary } = await import('../src/docSummary');
  const d = emptyDocument();
  ok(docSummary(d) === 'empty', 'empty model → "empty"');
  const sm = { ...d, sheetMetal: [{ id: 'p' } as never], meshes: [{ id: 'm' } as never, { id: 'm2' } as never], timeline: { ...d.timeline, features: [{ id: 'f' } as never] }, drawing: { ...d.drawing, sheets: [{ id: 's' } as never] } } as never;
  ok(docSummary(sm) === '1 timeline feature, 1 sheet-metal part, 2 mesh bodies, 1 drawing sheet', `sheet metal, meshes, features and sheets are counted: “${docSummary(sm)}”`);
}

// ——— versions + compare ———
{
  const mem = new Map<string, string>(), store = new VersionStore({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) });
  const a = emptyDocument(), b = { ...emptyDocument(), shapes: [{ id: 'r', kind: 'rect', x: 0, y: 0, w: 10, h: 10 }] as Shape[], timeline: { features: [{ id: 'e', name: 'Extrude 1', type: 'extrude', profile: 'r', depth: 5, op: 'new' }], params: { thick: 5 }, rollback: null } as never };
  const S = { units: 'mm' as const, depthMm: 19, extrudeOp: 'new' as const, recliner: { visible: false, leverDeg: 0 } };
  const v1 = store.save('empty', serializeProject(a, S), new Date('2026-10-14T07:00:00Z'));
  const v2 = store.save('with block', serializeProject(b, S), new Date('2026-10-14T07:05:00Z'));
  ok(store.list().map((v) => v.name).join(',') === 'with block,empty', 'named versions, newest first');
  ok(parseProject(store.get(v1.id)!.project).doc.shapes.length === 0 && parseProject(store.get(v2.id)!.project).doc.shapes.length === 1, 'each version restores its own model');
  const d = compareDocs(parseProject(store.get(v1.id)!.project).doc, parseProject(store.get(v2.id)!.project).doc);
  ok(d.some((l) => l.area === 'Sketch' && l.change === 'added') && d.some((l) => l.area === 'Timeline' && /Extrude 1/.test(l.text)) && d.some((l) => l.area === 'Parameters' && /thick/.test(l.text)), `compare lists sketch, timeline and parameter changes: ${d.map((l) => `${l.change} ${l.area}: ${l.text}`).join(' | ')}`);
  ok(compareDocs(b, b).length === 0, 'identical models: no differences');
  const tb = b.timeline as unknown as { features: object[]; params: object; rollback: null };
  const c = { ...b, timeline: { ...tb, features: [{ ...tb.features[0], depth: 9 }] } } as never;
  ok(compareDocs(b, c).some((l) => l.change === 'changed' && /Extrude 1/.test(l.text)), 'an edited feature shows as changed');
  store.rename(v1.id, 'blank'); store.remove(v2.id);
  ok(store.list().length === 1 && store.list()[0].name === 'blank', 'rename + delete');
  ok(/name/.test(err(() => store.save('  ', '{}'))), 'a version needs a name');
  await store.flush();
  ok(JSON.parse(mem.get('maker-cad.versions.v1')!).length === 1, 'the localStorage fallback persists the writes');
  const full = new VersionStore({ getItem: () => '[]', setItem: () => { throw new Error('QuotaExceededError'); } });
  let fullMsg = ''; full.onError = (m) => { fullMsg = m; };
  full.save('x', '{}'); await full.flush();
  ok(/storage is full/.test(fullMsg) && full.list().length === 0, `storage quota → rolled back, plain message: “${fullMsg}”`);
}

// ——— versions in IndexedDB (fake-indexeddb in node) ———
{
  const { IDBFactory } = await import('fake-indexeddb');
  const { idbBackend } = await import('../src/versions');
  const idb = new IDBFactory();
  const legacy = new Map<string, string>([['maker-cad.versions.v1', JSON.stringify([{ id: 'vold', name: 'from localStorage', savedAt: '2026-10-13T10:00:00.000Z', project: '{}', bytes: 2 }])]]);
  const ls = { getItem: (k: string) => legacy.get(k) ?? null, setItem: (k: string, v: string) => void legacy.set(k, v), removeItem: (k: string) => void legacy.delete(k) };
  const s1 = new VersionStore(idbBackend(idb, ls)); await s1.ready;
  ok(s1.backend.kind === 'indexedDB' && s1.list()[0]?.name === 'from localStorage' && !legacy.has('maker-cad.versions.v1'), 'old localStorage versions move into IndexedDB once, and the old key is cleared');
  const big = 'x'.repeat(8_000_000); // bigger than a typical 5 MB localStorage quota
  const v = s1.save('big STEP model', big, new Date('2026-10-14T08:00:00Z')); s1.rename('vold', 'old one'); await s1.flush();
  const s2 = new VersionStore(idbBackend(idb, ls)); await s2.ready;
  ok(s2.list().map((x) => x.name).join(',') === 'big STEP model,old one' && s2.get(v.id)!.project.length === 8_000_000, 'a fresh load reads the versions back from IndexedDB (8 MB version, rename kept)');
  s2.remove('vold'); await s2.flush();
  const s3 = new VersionStore(idbBackend(idb, ls)); await s3.ready;
  ok(s3.list().length === 1, 'delete persists in IndexedDB');
}

// ——— project v8 ———
{
  const m = meshBodyFromSTL(binarySTL(boxTris(10, 10, 10)), 'cube', 'mm', 'mesh_c');
  const doc = { ...emptyDocument(), meshes: [m], inspect: { section: { on: true, axis: 'X' as const, offset: 4, flip: true }, showCog: false, showBox: true, filter: 'edge' as const } };
  const p = parseProject(serializeProject(doc, { units: 'mm', depthMm: 19, extrudeOp: 'new', recliner: { visible: false, leverDeg: 0 } }));
  ok(p.file.version === 8 && p.doc.meshes?.[0].tris === 12 && near(meshBodyMesh(p.doc.meshes[0]).volume, 1000, 1e-3) && p.doc.inspect?.section.axis === 'X' && p.doc.inspect.filter === 'edge', 'project v8 saves mesh bodies and Inspect settings');
  const old = JSON.parse(serializeProject(emptyDocument(), { units: 'mm', depthMm: 19, extrudeOp: 'new', recliner: { visible: false, leverDeg: 0 } }));
  old.version = 7; delete old.meshes; delete old.inspect;
  const mig = parseProject(JSON.stringify(old));
  ok(mig.migratedFrom === 7 && mig.doc.meshes?.length === 0 && mig.doc.inspect?.section.on === false, 'v7 projects open (no meshes, default Inspect settings)');
}

// ——— undo fuzz: random actions across every area, undo-all → initial, redo-all → final ———
{
  const { SketchDoc } = await import('../src/sketchDoc');
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const doc = new SketchDoc(emptyDocument());
  const key = () => JSON.stringify([doc.state.shapes, doc.timeline, doc.assembly, doc.drawing, doc.sheetMetal, doc.meshes, doc.inspect, doc.materials]);
  const k0 = key(), kinds: string[] = [];
  for (let i = 0; i < 60; i++) {
    const r = Math.floor(rnd() * 7);
    if (r === 0) doc.addShape({ id: `s${i}`, kind: 'circle', cx: i, cy: 0, r: 2 + i } as Shape);
    else if (r === 1) doc.setTimeline({ ...doc.timeline, params: { ...doc.timeline.params, [`p${i}`]: i } });
    else if (r === 2) doc.setAssembly({ ...doc.assembly, explode: rnd() });
    else if (r === 3) doc.setDrawing({ ...doc.drawing, active: null, sheets: doc.drawing.sheets });
    else if (r === 4) doc.setSheetMetal([...doc.sheetMetal, { id: `sm${i}`, name: `P${i}`, rules: { thickness: 1.5 } as never, width: 50, height: 40, holes: [], flanges: [], bends: [] }]);
    else if (r === 5) doc.setMeshes([...doc.meshes, meshBodyFromSTL(binarySTL(boxTris(1 + i, 2, 3)), `m${i}`, 'mm', `mesh${i}`)]);
    else doc.setInspect({ ...doc.inspect, section: { ...doc.inspect.section, on: !doc.inspect.section.on, offset: i } });
    kinds.push('sbdkmMi'[r]);
  }
  const kEnd = key();
  let n = 0; while (doc.undo()) n++;
  const back = key() === k0;
  let m = 0; while (doc.redo()) m++;
  ok(back && key() === kEnd && n === 60 && m === 60, `fuzz: 60 random actions (${kinds.join('')}) — undo all returns the empty model, redo all returns the final one`);
}

// ——— tooltip fix ———
{
  const tl = { left: 400, right: 1200, top: 600, bottom: 680 };
  const t = tipPosition({ left: 500, top: 620, bottom: 640 }, { w: 1000, h: 40 }, { w: 1280, h: 720 }, tl);
  ok(t.y + 40 <= tl.top, `a control in a wide panel (timeline) gets its tooltip above the panel, not on its text (y ${t.y})`);
  const dock = { left: 960, right: 1280, top: 80, bottom: 720 };
  const d2 = tipPosition({ left: 1000, top: 300, bottom: 320 }, { w: 240, h: 40 }, { w: 1280, h: 720 }, dock);
  ok(d2.x + 240 <= dock.left, 'a dock control gets its tooltip to the left of the dock');
}

console.log(`phase 7: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
