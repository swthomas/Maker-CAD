/** Phase 4 inspection: 3D picking (vertex / edge / face), measure (distance, angle, radius, edge length, area),
 * section (capped cut), mass properties (density library, CoG, box) and body-to-body interference. Real kernel +
 * real manifold, headless three.js (no WebGL). */
import * as THREE from 'three';
import Module from 'manifold-3d';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult } from '../src/kernel/mesh';
import { fillKernelGroup, kernelRootTransform } from '../src/kernel/sceneGroup';
import { InterferenceChecker } from '../src/assembly/interference';
import { pick3d, edgePolylines, faceTriangles } from '../src/inspect/pick';
import { circle3, edgeInfo, faceInfo, measure, type Pick, type V3 } from '../src/inspect/measure';
import { bodyMass, massOf, meshVolume, totalMass, fmtMass } from '../src/inspect/massProps';
import { MATERIALS, guessMaterial, materialById } from '../src/inspect/materials';
import { sectionBody, sectionRange } from '../src/inspect/section';
import { CAP_COLOR, fillOverlayGroup, fillSectionGroup } from '../src/inspect/inspectScene';
import type { Shape } from '../src/types';

let pass = 0, fail = 0;
const ok = (name: string, c: unknown, extra = '') => { if (c) { pass++; console.log(`ok   ${name}`); } else { fail++; console.log(`FAIL ${name} ${extra}`); } };
const near = (a: number, b: number, e = 1e-3) => Math.abs(a - b) <= e;
const M = await Module(); M.setup();
const rc = await loadKernelNode();
// Block 100×60×20 at the origin; Peg Ø20 × 30 standing apart.
const shapes: Shape[] = [
  { id: 'blk', kind: 'rect', x: 0, y: 0, w: 100, h: 60 },
  { id: 'peg', kind: 'circle', cx: 200, cy: 30, r: 10 } as Shape,
];
const tl = { features: [
  { id: 'e1', name: 'Block', type: 'extrude', profile: 'blk', depth: 20, op: 'new' },
  { id: 'e2', name: 'Peg', type: 'extrude', profile: 'peg', depth: 30, op: 'new' },
], params: {}, rollback: null } as never;
const out = meshResult(rc, evaluateTimeline(rc, shapes, tl));
const [blk, peg] = out.bodies;
ok('two bodies', out.bodies.length === 2, out.bodies.map((b) => `${b.name} ${b.bbox.map((v) => v.toFixed(1))}`).join(' | '));
ok('meshes carry B-rep face and edge groups', blk.faceGroups!.length / 3 === blk.faces && blk.edgeGroups!.length / 3 === 12, `${blk.faceGroups?.length} ${blk.edgeGroups?.length}`);

// ——— mass properties ———
const mv = meshVolume(blk.position, blk.index);
ok('mesh volume = kernel volume (block 120 000 mm³)', near(mv.volume, 120000, 1) && near(blk.volume, 120000, 1), `${mv.volume}`);
ok('centroid at the block centre (50, 30, 10)', near(mv.centroid[0], 50) && near(mv.centroid[1], 30) && near(mv.centroid[2], 10), mv.centroid.join());
const pv = meshVolume(peg.position, peg.index);
ok('peg mesh volume ≈ π·10²·30 within the tessellation (2 %)', Math.abs(pv.volume / (Math.PI * 100 * 30) - 1) < 0.02, `${pv.volume}`);
ok('mass properties use the exact B-rep volume (peg 9424.8 mm³), not the faceted mesh', near(bodyMass(peg, 'slate').volume, Math.PI * 100 * 30, 0.5) && near(bodyMass(peg, 'slate').cog[2], 15, 1e-3), `${bodyMass(peg, 'slate').volume}`);
ok('density library covers oaks, maple, walnut, steel, aluminium and slate', ['red-oak', 'white-oak', 'hard-maple', 'black-walnut', 'mild-steel', 'aluminium-6061', 'slate'].every((id) => MATERIALS.some((m) => m.id === id)));
ok('mass = volume × density (120 cm³ red oak = 84.6 g)', near(massOf(120000, 705), 0.0846, 1e-9) && fmtMass(0.0846) === '84.6 g');
const bm = bodyMass(blk, 'mild-steel');
ok('steel block: 0.942 kg, box 0…100 × 0…60 × 0…20', near(bm.mass, 0.942, 1e-6) && bm.bbox.map((v) => Math.round(v)).join() === '0,0,0,100,60,20', `${bm.mass} ${bm.bbox}`);
const t = totalMass([bodyMass(blk, 'mild-steel'), bodyMass(peg, 'aluminium-6061')]);
const px = 200, pm = massOf(peg.volume, 2700), cogX = (bm.mass * 50 + pm * px) / (bm.mass + pm);
ok('combined CoG is mass-weighted', near(t.cog[0], cogX, 1e-3) && near(t.bbox[3], 210, 0.01), `${t.cog} vs ${cogX}`);
ok('free-text BOM materials map to the library', guessMaterial('Oak') === 'red-oak' && guessMaterial('White oak') === 'white-oak' && guessMaterial('Steel') === 'mild-steel' && guessMaterial('Walnut') === 'black-walnut' && guessMaterial('Birch ply') === undefined);
ok('unknown material falls back to red oak', materialById('nope').id === 'red-oak');

// ——— edge / face classification ———
const pegEdges = [...edgePolylines(peg).values()].map(edgeInfo);
const circ = pegEdges.filter((e) => e.circle);
ok('peg: two circular edges, radius 10', circ.length >= 2 && circ.every((e) => near(e.circle!.radius, 10, 0.05)), pegEdges.map((e) => (e.circle ? `r${e.circle.radius.toFixed(3)}` : e.line ? 'line' : '?')).join());
ok('rims are two half-circle arcs, each ≈ π·10 long', circ.length === 4 && circ.every((e) => Math.abs(e.length - Math.PI * 10) < 0.2 && !e.circle!.full), circ.map((e) => e.length.toFixed(2)).join());
ok('a closed circle polyline counts as a full circle', edgeInfo(Array.from({ length: 25 }, (_, i) => [5 * Math.cos(i * Math.PI / 12), 5 * Math.sin(i * Math.PI / 12), 0] as V3)).circle?.full === true);
const pegFaces = Array.from({ length: peg.faces }, (_, i) => faceInfo(...Object.values(faceTriangles(peg, peg.faceGroups![i * 3 + 2])) as [V3[], V3[]]));
const cyl = pegFaces.find((f) => f.cylinder);
ok('peg side is a cylinder of radius 10, axis Z', !!cyl && near(cyl.cylinder!.radius, 10, 0.05) && near(Math.abs(cyl.cylinder!.axis[2]), 1, 1e-6), JSON.stringify(cyl?.cylinder));
ok('peg ends are planes', pegFaces.filter((f) => f.plane).length === 2);
const c3 = circle3([1, 0, 0], [0, 1, 0], [-1, 0, 0])!;
ok('3-point circle', near(c3.radius, 1) && near(c3.centre[0], 0) && near(c3.centre[1], 0));

// ——— 3D picking through a real camera ———
const root = new THREE.Group(); kernelRootTransform(root);
const scene = new THREE.Scene(); scene.add(root);
fillKernelGroup(root, out);
scene.updateMatrixWorld(true);
const toKernel = root.matrixWorld.clone().invert();
const W = 800, H = 600;
const cam = new THREE.PerspectiveCamera(40, W / H, 1, 5000);
const look = (k: V3, dir: V3) => { const w = new THREE.Vector3(...k).applyMatrix4(root.matrixWorld); cam.position.copy(w.clone().add(new THREE.Vector3(...dir).transformDirection(root.matrixWorld).multiplyScalar(400))); cam.lookAt(w); cam.updateMatrixWorld(); cam.updateProjectionMatrix(); };
const ndcOf = (k: V3) => { const p = new THREE.Vector3(...k).applyMatrix4(root.matrixWorld).project(cam); return { x: p.x, y: p.y }; };
const meshes = root.children;
const pickAt = (k: V3, filter?: 'face' | 'edge' | 'point') => pick3d(cam, meshes, ndcOf(k), { w: W, h: H }, toKernel, { filter });
look([50, 30, 10], [0.5, 0.9, 0.6]);
const top = pickAt([40, 20, 20]);
ok('click inside the top face → planar face, area 6000 mm²', top?.kind === 'face' && near(faceInfo(top.tri, top.nrm).area, 6000, 0.5), `${top?.kind} ${top && top.kind === 'face' ? faceInfo(top.tri, top.nrm).area : ''} body ${top?.body}`);
const corner = pickAt([100, 60, 20]);
ok('click near a corner snaps to the vertex (100, 60, 20)', corner?.kind === 'point' && near(corner.p[0], 100) && near(corner.p[1], 60) && near(corner.p[2], 20), JSON.stringify(corner));
const edge = pickAt([100, 30, 20]);
ok('click on an edge → straight edge, length 60', edge?.kind === 'edge' && near(edgeInfo(edge.pts).length, 60, 1e-3), `${edge?.kind} ${edge && edge.kind === 'edge' ? edgeInfo(edge.pts).length : ''}`);
const miss = pick3d(cam, meshes, { x: 0.98, y: 0.98 }, { w: W, h: H }, toKernel);
ok('click on empty space → nothing', miss === null);
const front = pickAt([70, 60, 5], 'face');
ok('front face (y = 60), normal +Y', front?.kind === 'face' && faceInfo(front.tri, front.nrm).plane && near(faceInfo(front.tri, front.nrm).plane!.n[1], 1, 1e-6), JSON.stringify(front && front.kind === 'face' && faceInfo(front.tri, front.nrm)));
// ——— measurements ———
const top2 = top as Pick, fr = front as Pick;
const mTF = measure(top2, fr);
const get = (m: ReturnType<typeof measure>, l: string) => m.readings.find((r) => r.label === l)?.value;
ok('top ↔ front: angle between normals 90°, touching (min distance 0)', near(get(mTF, 'Angle between normals')!, 90, 1e-6) && near(get(mTF, 'Minimum distance')!, 0, 1e-6), mTF.summary);
look([50, 30, 10], [0.5, -0.9, -0.6]);
const bottom = pickAt([60, 20, 0], 'face');
const mTB = measure(top2, bottom!);
ok('top ↔ bottom: parallel planes 20 mm apart', near(get(mTB, 'Plane separation')!, 20, 1e-4) && near(get(mTB, 'Minimum distance')!, 20, 1e-4) && near(get(mTB, 'Angle between normals')!, 180, 1e-6), mTB.summary);
const pp = measure({ kind: 'point', body: 'x', p: [0, 0, 0] }, { kind: 'point', body: 'x', p: [30, 40, 0] });
ok('point ↔ point distance 50 with ΔX/ΔY/ΔZ', get(pp, 'Distance') === 50 && get(pp, 'ΔX') === 30 && get(pp, 'ΔY') === 40);
const e1 = edge as Pick;
look([200, 30, 15], [0.4, 0.9, 0.7]);
const pegRim = pickAt([200, 40, 30], 'edge');
ok('pick the peg rim → circular edge, radius 10, Ø20', pegRim?.kind === 'edge' && near(get(measure(pegRim), 'Radius')!, 10, 0.05) && near(get(measure(pegRim), 'Diameter')!, 20, 0.1), pegRim ? measure(pegRim).summary : 'none');
const pegSide = pickAt([200, 40, 15], 'face');
ok('pick the peg side → cylindrical face, radius 10', pegSide?.kind === 'face' && near(get(measure(pegSide), 'Radius')!, 10, 0.05), pegSide ? measure(pegSide).summary : 'none');
const mE = measure(e1, pegRim!);
ok('edge ↔ circular edge: minimum distance and the angle (line ⟂ circle plane … edge along Y vs rim normal Z = 0°)', get(mE, 'Minimum distance')! > 80 && near(get(mE, 'Angle')!, 0, 1e-3), mE.summary);
const ll = measure({ kind: 'edge', body: 'a', edge: 1, pts: [[0, 0, 0], [10, 0, 0]], p: [0, 0, 0] }, { kind: 'edge', body: 'b', edge: 2, pts: [[0, 5, 3], [10, 15, 3]], p: [0, 5, 3] });
ok('edge ↔ edge angle 45° and skew distance 3 + … (closest points)', near(get(ll, 'Angle')!, 45, 1e-6) && near(get(ll, 'Minimum distance')!, Math.hypot(5, 3), 1e-6), ll.summary);
ok('single straight edge reports its length', get(measure(e1), 'Edge length') === 60 || near(get(measure(e1), 'Edge length')!, 60));

// ——— section ———
const s1 = sectionBody(M, blk, { axis: 'Z', offset: 5, flip: false })!;
ok('section at z = 5 keeps the lower 5 mm (30 000 mm³) and caps the cut (6000 mm²)', near(meshVolume(s1.position, s1.index).volume, 30000, 1) && near(s1.capArea, 6000, 0.5), `${meshVolume(s1.position, s1.index).volume} cap ${s1.capArea}`);
const s2 = sectionBody(M, blk, { axis: 'X', offset: 25, flip: true })!;
ok('flipped X section keeps x ≥ 25 (90 000 mm³), cap 60 × 20', near(meshVolume(s2.position, s2.index).volume, 90000, 1) && near(s2.capArea, 1200, 0.5), `${meshVolume(s2.position, s2.index).volume} ${s2.capArea}`);
const s3 = sectionBody(M, peg, { axis: 'Y', offset: 30, flip: false })!;
ok('peg cut through its axis: half volume, cap 20 × 30 = 600 mm²', Math.abs(meshVolume(s3.position, s3.index).volume / (pv.volume / 2) - 1) < 1e-3 && near(s3.capArea, 600, 1), `${s3.capArea}`);
const s4 = sectionBody(M, blk, { axis: 'Z', offset: -5, flip: false })!;
ok('plane below the body → nothing left', s4.index.length === 0);
ok('section slider range spans the bodies', sectionRange(out.bodies, 'Z').join() === '-1,31' && sectionRange([], 'X').join() === '-100,100', sectionRange(out.bodies, 'Z').join());

// ——— interference across bodies ———
const chk = new InterferenceChecker(M);
// a second block modelled 60 mm along X and 5 mm up: overlaps the first by 40 × 60 × 15 = 36 000 mm³
const sh = (b: typeof blk, d: V3) => { const p = new Float32Array(b.position); for (let i = 0; i < p.length; i += 3) { p[i] += d[0]; p[i + 1] += d[1]; p[i + 2] += d[2]; } return { ...b, id: 'blk2', name: 'Block 2', position: p, bbox: [b.bbox[0] + d[0], b.bbox[1] + d[1], b.bbox[2] + d[2], b.bbox[3] + d[0], b.bbox[4] + d[1], b.bbox[5] + d[2]] }; };
const cl = chk.bodyClashes([...out.bodies, sh(blk, [60, 0, 5])]);
ok('block ↔ block 2 overlap 40 × 60 × 15 = 36 000 mm³; peg clear', cl.length === 1 && cl[0].a === blk.id && cl[0].b === 'blk2' && near(cl[0].volume, 36000, 1), JSON.stringify(cl.map((c) => [c.a, c.b, c.volume])));
ok('the overlap solid is returned for display (box 60…100 × 0…60 × 5…20)', cl[0] && cl[0].bbox.map((v) => Math.round(v)).join() === '60,0,5,100,60,20' && near(meshVolume(cl[0].position, cl[0].index).volume, 36000, 1), cl[0]?.bbox.join());
ok('no clashes among disjoint bodies', chk.bodyClashes([blk, peg]).length === 0);
chk.reset();

// ——— scene builders (headless three.js) ———
{
  const ok2 = (c: unknown, m: string) => ok(m, c);
  const g = new THREE.Group();
  fillSectionGroup(g, [s1, sectionBody(M, peg, { axis: 'Z', offset: 5, flip: false })!], { axis: 'Z', offset: 5, flip: false }, [0, 0, 0, 210, 60, 30]);
  const sec = g.children.filter((c) => c.userData.section);
  const plane = g.getObjectByName('section-plane') as THREE.Mesh;
  ok2(sec.length === 2 && sec.every((c) => c.userData.capTris > 0), 'section group: one mesh per body, each with cap triangles');
  const col = ((sec[0] as THREE.Mesh).geometry.getAttribute('color') as THREE.BufferAttribute), capC = new THREE.Color(CAP_COLOR);
  let capV = 0; for (let i = 0; i < col.count; i++) if (Math.abs(col.getX(i) - capC.r) < 1e-6 && Math.abs(col.getY(i) - capC.g) < 1e-6) capV++;
  ok2(capV === sec[0].userData.capTris * 3, 'cap faces are coloured orange (vertex colours)');
  plane.updateMatrixWorld(true);
  const pn = new THREE.Vector3(0, 0, 1).applyQuaternion(plane.quaternion);
  ok2(plane && Math.abs(plane.position.z - 5) < 1e-9 && Math.abs(pn.z) > 0.999, 'section plane quad at z = 5, normal along Z');
  fillSectionGroup(g, [s2], { axis: 'X', offset: 25, flip: true }, [0, 0, 0, 100, 60, 20]);
  const q = g.getObjectByName('section-plane') as THREE.Mesh, qn = new THREE.Vector3(0, 0, 1).applyQuaternion(q.quaternion);
  ok2(Math.abs(q.position.x - 25) < 1e-9 && Math.abs(qn.x) > 0.999, 'X plane quad faces along X');
  fillSectionGroup(g, null, null, null);
  ok2(g.children.length === 0, 'section off clears the group');
  const o = new THREE.Group();
  fillOverlayGroup(o, { points: [[0, 0, 0], [10, 0, 0]], segments: [[[0, 0, 0], [10, 0, 0]]], highlight: [{ tri: (top as any).tri }, { pts: (edge as any).pts }], cog: [50, 30, 10], box: [0, 0, 0, 100, 60, 20], clash: [cl[0]] }, 200);
  const names = o.children.map((c) => c.name).sort().join();
  ok2(names === 'bbox,clash-solid,cog,measure-line,measure-point,measure-point,pick-edge,pick-face', names);
  ok2((o.getObjectByName('cog') as THREE.Object3D).position.distanceTo(new THREE.Vector3(50, 30, 10)) < 1e-9, 'CoG marker at the CoG');
  const mat = (n: string) => ((o.getObjectByName(n) as THREE.Mesh).material as THREE.Material);
  ok2(mat('pick-face').depthTest && mat('pick-face').polygonOffset && mat('pick-edge').depthTest, 'picked face / edge highlights are depth-tested (a face on the far side no longer shows through the body)');
  ok2(!mat('measure-line').depthTest && !mat('clash-solid').depthTest, 'dimension lines and clash solids draw through the model on purpose');
  fillOverlayGroup(o, {}, 200);
  ok2(o.children.length === 0, 'empty overlay clears');
}
console.log(`inspect: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
