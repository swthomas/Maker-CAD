/**
 * Unit tests for the CAD layer: project save/load round-trip (incl. undo), through-holes on extrude, Cut,
 * STEP write + parse-back (own checker + occt-import-js), and fabrication DXF/STEP/STL validation.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import DxfParser from 'dxf-parser';
import { unzipSync, strFromU8 } from 'fflate';
import occtimportjs from 'occt-import-js';
import { edgeManifold, meshBBox, meshVolume, weld } from '../src/csg';
import { initCSGNode } from '../src/csgNode';
import { evaluateBodies, holesFor, pointInPoly } from '../src/bodies';
import { fabPackageForEditor, flatPartDXF, validateFabDXF } from '../src/fab';
import { CYL_SEGMENTS_SOLID } from '../src/exportMesh';
import { emptyDocument, parseProject, serializeProject, type ProjectSettings } from '../src/project';
import { samplePlateDocument } from '../src/samplePlate';
import { sampleDocument } from '../src/sampleSketch';
import { SketchDoc } from '../src/sketchDoc';
import { checkSTEP, toSTEP } from '../src/step';
import { inspectBinarySTL } from '../src/stl';
import type { DocumentState } from '../src/types';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
function ok(cond: unknown, what: string): void {
  n++;
  if (!cond) { console.error(`FAIL: ${what}`); process.exit(1); }
}
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
await initCSGNode();
const occt = await occtimportjs();

// ——— 1. Project save / load ———
{
  const doc = sampleDocument();
  doc.shapes.push({ id: 'pocket', kind: 'rect', x: 200, y: 60, w: 60, h: 40 });
  doc.solids.push({ id: 'cut1', sourceShapeId: 'pocket', kind: 'box', width: 60, height: 40, depth: 6, cx: 230, cy: 80, op: 'cut' });
  doc.solids[0].material = 'oak';
  const settings: ProjectSettings = { units: 'in', depthMm: 12.7, extrudeOp: 'cut', recliner: { visible: false, leverDeg: 21.5 } };
  const text = serializeProject(doc, settings, '2026-10-11T00:00:00.000Z');
  const back = parseProject(text);
  ok(JSON.stringify(back.doc.shapes) === JSON.stringify(doc.shapes), 'project: shapes round-trip exactly (incl. H constraint)');
  ok(JSON.stringify(back.doc.solids) === JSON.stringify(doc.solids), 'project: solids round-trip exactly (op, material, depth)');
  ok(JSON.stringify(back.settings) === JSON.stringify(settings), 'project: units / depth / op / recliner round-trip');
  ok(serializeProject(back.doc, back.settings, '2026-10-11T00:00:00.000Z') === text, 'project: save → load → save is byte-identical');
  ok(back.file.version === 8 && back.file.format === 'maker-cad-project', 'project: versioned format header');
  for (const [bad, why] of [['{', 'not JSON'], ['{"format":"x"}', 'wrong format'], [text.replace('"version": 8', '"version": 99'), 'future version'], [text.replace('"sourceShapeId": "board"', '"sourceShapeId": "nope"'), 'dangling profile']] as const) {
    let threw = false;
    try { parseProject(bad); } catch { threw = true; }
    ok(threw, `project: rejects ${why}`);
  }
  // Loading goes through undo.
  const sd = new SketchDoc();
  sd.addShape({ id: 'a', kind: 'circle', cx: 0, cy: 0, r: 5 });
  sd.load(back.doc);
  ok(sd.state.shapes.length === doc.shapes.length && sd.state.solids.length === 2, 'load replaces the document');
  sd.undo();
  ok(sd.state.shapes.length === 1 && sd.state.shapes[0].id === 'a', 'undo after load restores the previous document');
  sd.redo();
  ok(JSON.stringify(sd.state.solids) === JSON.stringify(doc.solids), 'redo re-applies the loaded document');
  sd.load(emptyDocument());
  ok(sd.state.shapes.length === 0 && sd.canUndo, 'New = empty document, undoable');
  // syncSolids keeps op/material when the profile is edited.
  const sd2 = new SketchDoc(back.doc);
  sd2.updateShape({ id: 'pocket', kind: 'rect', x: 190, y: 60, w: 60, h: 40 });
  ok(sd2.state.solids.find((s) => s.id === 'cut1')?.op === 'cut' && sd2.state.solids[0].material === 'oak', 'editing a profile keeps solid op + material');
  // Cut must overlap something.
  const sd3 = new SketchDoc({ shapes: [{ id: 'c', kind: 'circle', cx: 0, cy: 0, r: 5 }], solids: [], selectedId: 'c' });
  ok(typeof sd3.extrude(5, 'c', 'cut') === 'string', 'Cut with nothing to cut is refused');
}

// ——— 2. Holes on extrude ———
{
  const doc = sampleDocument(); // 300×200 board + slot + 5 circles inside + 2 lines
  const holes = holesFor(doc, doc.solids[0]).map((h) => h.id).sort();
  ok(JSON.stringify(holes) === JSON.stringify(['handle', 'hole-1', 'hole-2', 'hole-3', 'hole-4', 'slot']), `inner loops become holes (${holes})`);
  const [b] = evaluateBodies(doc);
  const em = edgeManifold(b.mesh);
  ok(em.ok, `board with 6 holes is watertight / edge-manifold (${JSON.stringify(em)})`);
  // Expected triangles: caps = outer(4) + 5 circles×48 + slot(4) vertices, 6 holes → per cap tris = V + 2H − 2; sides = 2 × edges.
  const V = 4 + 5 * CYL_SEGMENTS_SOLID + 4, H = 6;
  const expectTris = 2 * (V + 2 * H - 2) + 2 * V;
  ok(b.mesh.indices.length / 3 === expectTris, `board STL triangle count ${b.mesh.indices.length / 3} = ${expectTris}`);
  const holeArea = 4 * (0.5 * CYL_SEGMENTS_SOLID * 16 * Math.sin((2 * Math.PI) / CYL_SEGMENTS_SOLID)) + 0.5 * CYL_SEGMENTS_SOLID * 225 * Math.sin((2 * Math.PI) / CYL_SEGMENTS_SOLID) + 80 * 20;
  ok(near(meshVolume(b.mesh), (300 * 200 - holeArea) * 19, 1), `board volume ${meshVolume(b.mesh).toFixed(1)} = slab − holes`);
  ok(b.profile?.length === 1 && b.profile[0].holes.filter((h) => h.kind === 'circle').length === 5 && b.profile[0].holes.length === 6, 'flat profile keeps 5 true circles + the slot');
  // An extruded circle inside the board is a separate body (a dowel), not a hole; an island inside a hole is ignored.
  const d2: DocumentState = structuredClone(doc);
  d2.solids.push({ id: 'dowel', sourceShapeId: 'handle', kind: 'cylinder', width: 30, height: 30, depth: 40, cx: 150, cy: 100 });
  d2.shapes.push({ id: 'island', kind: 'circle', cx: 150, cy: 100, r: 5 });
  const bs2 = evaluateBodies(d2);
  ok(bs2.length === 2 && !bs2[0].holeShapeIds.includes('handle') && !bs2[0].holeShapeIds.includes('island') && bs2[1].holeShapeIds.includes('island'), 'extruded inner profile is a body; a loop inside it bores that body, not the board');
  // STL through the real exporter path stays watertight after welding.
  ok(edgeManifold(weld(new Float32Array([...b.mesh.indices].flatMap((i) => [b.mesh.positions[i * 3], b.mesh.positions[i * 3 + 1], b.mesh.positions[i * 3 + 2]])))).ok, 'triangle soup re-welds to a closed mesh');
}

// ——— 3. Cut (subtract) ———
{
  const doc = sampleDocument();
  doc.shapes.push({ id: 'pocket', kind: 'rect', x: 200, y: 60, w: 60, h: 40 }, { id: 'notch', kind: 'rect', x: 290, y: 90, w: 30, h: 20 });
  doc.solids.push({ id: 'cut-pocket', sourceShapeId: 'pocket', kind: 'box', width: 60, height: 40, depth: 6, cx: 230, cy: 80, op: 'cut' });
  const [blind] = evaluateBodies(doc);
  const base = evaluateBodies(sampleDocument())[0];
  ok(edgeManifold(blind.mesh).ok, 'pocketed board is watertight');
  ok(near(meshVolume(base.mesh) - meshVolume(blind.mesh), 60 * 40 * 6, 0.5), `blind cut removes 60×40×6 (${(meshVolume(base.mesh) - meshVolume(blind.mesh)).toFixed(2)})`);
  ok(blind.blindCutIds.includes('cut-pocket') && blind.profile === null, 'blind cut → not a flat profile');
  const bb = meshBBox(blind.mesh);
  ok(near(bb.max[2], 19) && near(bb.min[2], 0), 'cut leaves the body envelope intact');
  doc.solids = doc.solids.filter((s) => s.op !== 'cut');
  doc.shapes = doc.shapes.filter((s) => s.id !== 'pocket'); // an unused inner rect would become a hole
  doc.solids.push({ id: 'cut-notch', sourceShapeId: 'notch', kind: 'box', width: 30, height: 20, depth: 50, cx: 305, cy: 100, op: 'cut' });
  const [thru] = evaluateBodies(doc);
  ok(edgeManifold(thru.mesh).ok && near(meshVolume(base.mesh) - meshVolume(thru.mesh), 10 * 20 * 19, 0.5), 'through edge-notch removes 10×20×19');
  ok(thru.profile?.length === 1 && thru.profile[0].outer.kind === 'poly' && thru.profile[0].outer.pts.length === 8, `through cut is folded into the flat outline (${thru.profile?.[0].outer.kind === 'poly' ? thru.profile[0].outer.pts.length : '?'} vertices)`);
  const missDoc = sampleDocument();
  missDoc.shapes.push({ id: 'far', kind: 'rect', x: 1000, y: 1000, w: 10, h: 10 });
  missDoc.solids.push({ id: 'cut-far', sourceShapeId: 'far', kind: 'box', width: 10, height: 10, depth: 5, cx: 1005, cy: 1005, op: 'cut' });
  ok(evaluateBodies(missDoc)[0].cutIds.length === 0, 'a cut that misses removes nothing');
}

// ——— 4. STEP ———
{
  const doc = sampleDocument();
  doc.shapes.push({ id: 'pocket', kind: 'rect', x: 200, y: 60, w: 60, h: 40 });
  doc.solids.push({ id: 'cut1', sourceShapeId: 'pocket', kind: 'box', width: 60, height: 40, depth: 6, cx: 230, cy: 80, op: 'cut' }, { id: 'peg', sourceShapeId: 'hole-1', kind: 'cylinder', width: 8, height: 8, depth: 30, cx: 20, cy: 20 });
  const bodies = evaluateBodies(doc);
  const text = toSTEP(bodies.map((b) => ({ name: b.id, mesh: b.mesh })), { product: 'test', timestamp: '2026-10-11T00:00:00' });
  const c = checkSTEP(text);
  ok(c.ok, `STEP parse-back clean (${c.errors.join('; ')})`);
  ok(c.schema.startsWith('AUTOMOTIVE_DESIGN') && c.solids.length === 2, `AP214, 2 MANIFOLD_SOLID_BREPs (${c.solids.length})`);
  const board = c.solids.find((s) => s.name === 'board-solid')!;
  // 5 holes (hole-1 is now a peg profile, so it is not a hole) → genus 5.
  ok(board.genus === 5, `board solid genus ${board.genus} = 5 through-holes (Euler–Poincaré)`);
  ok(near(board.bbox.max[0] - board.bbox.min[0], 300, 1e-3) && near(board.bbox.max[2] - board.bbox.min[2], 19, 1e-3), 'board solid bbox 300 × 200 × 19');
  const top = 1 + 1; // bottom cap + pocket floor are the only extra planar faces beyond the walls
  ok(board.faces < blindTriCount(bodies[0]) / 2 && board.faces >= top, `coplanar triangles merged into ${board.faces} faces`);
  const peg = c.solids.find((s) => s.name === 'peg')!;
  ok(peg.faces === CYL_SEGMENTS_SOLID + 2 && peg.genus === 0, `peg = ${peg.faces} faces (48 strips + 2 caps), genus 0`);
  const r = occt.ReadStepFile(new Uint8Array(Buffer.from(text)), null);
  ok(r.success && r.meshes.length === 2, `occt-import-js reads the file: ${r.success}, ${r.meshes.length} solids`);
  const om = r.meshes.find((m) => m.name.includes('board')) ?? r.meshes[0];
  const xs = om.attributes.position.array.filter((_, i) => i % 3 === 0);
  ok(near(Math.max(...xs) - Math.min(...xs), 300, 1e-3), 'occt bbox matches (300 mm)');
  const faceSum = r.meshes.reduce((s, m) => s + (m.brep_faces?.length ?? 0), 0);
  ok(faceSum === board.faces + peg.faces, `occt sees ${faceSum} B-rep faces = ours`);
}
function blindTriCount(b: { mesh: { indices: Uint32Array } }) { return b.mesh.indices.length / 3; }

// ——— 5. Fabrication DXF ———
{
  // Hand-made bad files must fail.
  const good = flatPartDXF({ outer: { kind: 'poly', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }] }, holes: [{ kind: 'circle', cx: 20, cy: 25, r: 5 }] });
  ok(validateFabDXF(good).ok, 'simple plate DXF passes');
  ok(!validateFabDXF(good.replace('$INSUNITS\n70\n4', '$INSUNITS\n70\n1')).ok, 'inch units rejected');
  const dupHole = flatPartDXF({ outer: { kind: 'poly', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }] }, holes: [{ kind: 'circle', cx: 20, cy: 25, r: 5 }, { kind: 'circle', cx: 20, cy: 25, r: 5 }] });
  ok(validateFabDXF(dupHole).errors.some((e) => /duplicate/.test(e)), 'duplicate hole rejected');
  const outside = flatPartDXF({ outer: { kind: 'poly', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }] }, holes: [{ kind: 'circle', cx: 200, cy: 25, r: 5 }] });
  ok(validateFabDXF(outside).errors.some((e) => /outside/.test(e)), 'second outer loop rejected');
  const crossing = flatPartDXF({ outer: { kind: 'poly', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }] }, holes: [{ kind: 'circle', cx: 98, cy: 25, r: 5 }] });
  ok(!validateFabDXF(crossing).ok, 'hole crossing the edge rejected');
  ok(validateFabDXF(good.replace('\n70\n1\n0\nVERTEX', '\n70\n0\n0\nVERTEX')).errors.some((e) => /open/.test(e)), 'open polyline rejected');
  ok(validateFabDXF(good.replace(/(ENTITIES\n)/, '$1  0\nTEXT\n  8\nCUT\n 10\n0\n 20\n0\n 40\n5\n  1\nhi\n')).errors.some((e) => /TEXT/.test(e)), 'text entity rejected');

  const parser = new DxfParser();
  const checkPkg = (label: string, pkg: ReturnType<typeof fabPackageForEditor>) => {
    let dxfs = 0;
    for (const [path, data] of pkg.files) {
      if (path.endsWith('.dxf')) {
        dxfs++;
        const text = strFromU8(data);
        const v = validateFabDXF(text);
        ok(v.ok, `${label} ${path}: ${v.errors.join('; ')}`);
        const pd = parser.parseSync(text) as unknown as { header: Record<string, unknown>; entities: { type: string; layer: string }[] };
        ok(pd.header.$INSUNITS === 4 && pd.entities.every((e) => e.layer === 'CUT' && (e.type === 'POLYLINE' || e.type === 'CIRCLE')), `${label} ${path}: dxf-parser agrees (mm, layer CUT, POLYLINE/CIRCLE only)`);
        ok(/_[a-z0-9-]+_\d+\.\dmm_qty\d+\.dxf$/i.test(path), `${label} ${path}: name has material, thickness, qty`);
      }
      if (path.endsWith('.stl')) {
        const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
        const s = inspectBinarySTL(buf);
        ok(s.sizeOk && s.normalsUnit && s.headerCount > 0, `${label} ${path}: STL well-formed`);
        const dv = new DataView(buf), tris = new Float32Array(s.headerCount * 9);
        for (let t = 0; t < s.headerCount; t++) for (let k = 0; k < 9; k++) tris[t * 9 + k] = dv.getFloat32(84 + t * 50 + 12 + k * 4, true);
        ok(edgeManifold(weld(tris)).ok, `${label} ${path}: STL is watertight`);
      }
      if (path.endsWith('.step')) {
        const c = checkSTEP(strFromU8(data));
        ok(c.ok && c.solids.length >= 1 && (c.solids.length === 1 || /weldment/.test(path)), `${label} ${path}: STEP parse-back (${c.solids.length} solid) ${c.errors.join('; ')}`);
      }
    }
    const zip = unzipSync(pkg.zip);
    ok(Object.keys(zip).length === pkg.files.size, `${label}: zip holds every file (${Object.keys(zip).length})`);
    ok(pkg.manifestCsv.startsWith('part,qty,material,thickness_mm,process,bbox_mm,files') && pkg.manifestCsv.trim().split('\n').length === pkg.groups.length + 1, `${label}: manifest has one row per part kind`);
    return dxfs;
  };

  const plate = fabPackageForEditor(samplePlateDocument(), false, { name: 'sample-plate', timestamp: 'test' });
  ok(checkPkg('sample-plate', plate) === 2, 'sample plate: 2 DXFs (steel plate + oak base)');
  const steel = plate.groups.find((g) => g.category === 'metal')!;
  const sv = validateFabDXF(flatPartDXF(steel.flat!));
  ok(sv.holes.length === 6 && sv.holes.filter((h) => h.kind === 'circle').length === 5 && near(sv.bbox.w, 300, 1e-6) && near(sv.bbox.h, 200, 1e-6), 'steel plate DXF: 300×200, 5 circles + slot');
  const oak = plate.groups.find((g) => g.category === 'wood')!;
  ok(oak.flat?.outer.kind === 'poly' && oak.flat.outer.pts.length === 8 && oak.flat.holes.length === 1, 'oak base: through notch folded into the outline + 1 hole');

  const rec = fabPackageForEditor(emptyDocument(), true, { name: 'recliner', timestamp: 'test' });
  const nd = checkPkg('recliner', rec);
  const flatMetal = rec.groups.filter((g) => g.category === 'metal' && g.flat);
  ok(nd === flatMetal.length + rec.groups.filter((g) => g.category === 'wood' && g.flat).length, 'recliner: one DXF per flat part kind');
  ok(flatMetal.length >= 10, `recliner: ${flatMetal.length} flat steel part kinds`);
  const spL = rec.groups.find((g) => g.slug === 'side-plate-left'), spR = rec.groups.find((g) => g.slug === 'side-plate-right');
  const spRadii = (g: typeof spL) => g!.flat!.holes.map((h) => (h.kind === 'circle' ? h.r : 0)).sort((a, b) => a - b).join();
  ok(spL?.qty === 1 && spR?.qty === 1 && spL.flat!.holes.length === spR.flat!.holes.length && spL.flat!.holes.length >= 5 && spRadii(spL) !== spRadii(spR), `side plates: left/right split (they differ in the shaft hole), ${spR?.flat?.holes.length} holes each`);
  const paired = rec.groups.filter((g) => g.category === 'metal' && g.flat && g.qty === 2);
  ok(paired.length >= 8, `${paired.length} mirrored steel parts grouped as qty 2`);
  ok(rec.groups.filter((g) => g.flat).every((g) => !g.flat!.holes.some((h) => h.kind === 'circle' && g.flat!.holes.some((w) => w.kind === 'poly' && pointInPoly({ x: h.cx, y: h.cy }, w.pts)))), 'no hole circle sits inside a cut-out window');
  ok(rec.groups.every((g) => g.category !== 'hardware' || !g.files.some((f) => f.endsWith('.dxf'))), 'hardware has no DXFs');
  ok(rec.groups.some((g) => g.category === 'hardware' && /shaft/i.test(g.name)), 'shaft is listed as hardware');

  // Files written by `npm run export:fab`, if present, must validate too.
  const disk = `${repo}/media/fab/recliner/metal`;
  if (existsSync(disk)) {
    for (const f of readdirSync(disk).filter((x) => x.endsWith('.dxf'))) {
      const v = validateFabDXF(readFileSync(`${disk}/${f}`, 'utf8'));
      ok(v.ok, `media/fab/recliner/metal/${f}: ${v.errors.join('; ')}`);
    }
  }
}

console.log(`test-cad: ${n} checks passed (project round-trip, holes, cut, STEP + occt, fabrication DXF/STEP/STL)`);
