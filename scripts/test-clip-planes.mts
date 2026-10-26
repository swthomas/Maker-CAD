/**
 * Camera clip planes (src/clipPlanes.ts + src/sceneClip.ts; ExtrudeView.syncClip runs them before every render).
 * Gauge r18: a fixed 5 … 8000 mm frustum dropped the far head stile of Bench's r17 bed. r18b: far/near ≤ 20000 z-fought
 * on the rb1 legs and a 2 %-of-target near floor cut the bed's foot board. r18c: world AABBs let near pass the sofa's
 * raked (−16°) stone panel with the eye 59 mm in front of it (blank view).
 *
 * 1–2 · synthetic: 20 m bounds at many distances (perspective and ortho) and close-ups, on surface samples of part
 *   boxes (clipPlanes on AABBs).
 * 3 · the app's own code on Gauge's builds (rb1 0.6 mm copper sleeves, r17 sofa with the raked panel, r17 bed) and
 *   his r18b / r18c / r18d poses: appScene (the view's meshes, instancing, edge lines, grid) → sceneClip → a headless
 *   render check (scripts/lib/raster.ts: near / far clipping, 24-bit depth, back faces culled) against an unclipped
 *   float64 reference. Each pose must draw what the reference draws (≤ 2 px of edge-sampling noise; pixels whose
 *   geometry is within 1 mm of the eye are the stated 1 mm-floor exception) and no fragment may lie in front of near.
 *   The near claim of src/clipPlanes.ts is checked as stated, against a clearance d computed here independently (the
 *   distance to each part's oriented box, or the exact surface distance when the box holds the eye, and the grid) and
 *   this camera's cosE: near ≥ max(1, min(5, 0.9 · cosE · d)), so near ≥ 5 whenever d ≥ 5 / (0.9 · cosE); and the
 *   view's nearest bound, near and far must be exactly the documented ones. r18e: every camera is the app's, in its pane
 *   (scripts/lib/appPane.ts: 884 × 1152 with the timeline strip, so the view offset is 35.5 px and cosE at fov 50 is
 *   0.8534; r18d's centred frustum quoted 0.862, S1 4.97 and 6.44 mm), and S1 / S2 / front6 again with the panels at
 *   their 60 % cap. The separation that resolves at the farthest drawn pixel, resolvableSeparation (facing), is
 *   reported (the real GL depth is measured in scripts/test-gl-view.mts). r18d adds Gauge's eye-in-the-end-block poses
 *   S1 / S2 / S2b / S4 (a non-convex part: only the exact inside distance keeps the sleeve wall) and his "front6" poses 6 mm from the rb1
 *   leg face and the sofa stone panel. Negative controls: r18b's AABB rule on the sofa pose (blank), r18b's 0.09 mm
 *   near on the rb1 (z-fight) and ebf03b4's fixed 8000 mm far on the bed (far clip) must each fail the same check.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { clipPlanes, depthStep, MAX_DEPTH_RATIO, NEAR_HARD_MIN_MM, resolvableSeparation } from '../src/clipPlanes';
import { frustumCosEdge, geometryDistance, sceneBounds, sceneClip } from '../src/sceneClip';
import { APP_PANE, PANES_CAP, applyPane, cosEdge, paneOffset, type Pane } from './lib/appPane';
import { appScene, type AppScene } from './lib/appScene';
import { renderCheck } from './lib/raster';
import { initCSGNode } from '../src/csgNode';
import { readImport } from '../src/importFormat';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';
import type { PartDef } from '../src/importFormat/types';

let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
const PREC_MM = 0.06, RESOLVE_K = 3;
type Box = { id: string; b: THREE.Box3 };
type Cam = (THREE.PerspectiveCamera | THREE.OrthographicCamera) & { near: number; far: number };
const corners = (b: THREE.Box3) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));
const N = 11;
function samples(b: THREE.Box3): THREE.Vector3[] {
  const out: THREE.Vector3[] = [], s = b.getSize(new THREE.Vector3());
  for (let ax = 0; ax < 3; ax++) for (const side of [0, 1]) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const u = i / (N - 1), v = j / (N - 1), p = new THREE.Vector3();
    const a1 = (ax + 1) % 3, a2 = (ax + 2) % 3;
    p.setComponent(ax, side ? b.max.getComponent(ax) : b.min.getComponent(ax));
    p.setComponent(a1, b.min.getComponent(a1) + u * s.getComponent(a1)); p.setComponent(a2, b.min.getComponent(a2) + v * s.getComponent(a2));
    out.push(p);
  }
  return out;
}
/** a camera at eye looking at target with the clip planes the view would set (the same inputs syncClip passes) */
function cam(bounds: THREE.Box3, parts: Box[] | null, eye: THREE.Vector3, target: THREE.Vector3, ortho: boolean, fov = 40, aspect = 1.6): Cam {
  const c: Cam = ortho ? new THREE.OrthographicCamera() : new THREE.PerspectiveCamera(fov, aspect);
  c.position.copy(eye); c.lookAt(target); c.updateMatrixWorld();
  if (c instanceof THREE.OrthographicCamera) { const h = eye.distanceTo(target) * Math.tan(THREE.MathUtils.degToRad(fov / 2)); c.top = h; c.bottom = -h; c.right = h * aspect; c.left = -h * aspect; }
  c.updateProjectionMatrix();
  let cosEdge = 1; const v = new THREE.Vector3();
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { v.set(x, y, 0.5).applyMatrix4(c.projectionMatrixInverse); cosEdge = Math.min(cosEdge, -v.z / v.length()); }
  const f = c.getWorldDirection(new THREE.Vector3());
  const r = clipPlanes({ min: bounds.min.toArray(), max: bounds.max.toArray(), parts: parts?.map((p) => ({ min: p.b.min.toArray(), max: p.b.max.toArray() })), cam: eye.toArray(), forward: f.toArray(), ortho, targetDist: eye.distanceTo(target), cosEdge });
  c.near = r.near; c.far = r.far; c.updateProjectionMatrix();
  return c;
}
/** clipped samples (in the lateral frustum, in front of the eye, outside [near, far]; boxes holding the eye skipped) and
 * the worst depth step over the visible samples */
function audit(c: Cam, parts: Box[]) {
  const f = c.getWorldDirection(new THREE.Vector3()), e = c.position, persp = c instanceof THREE.PerspectiveCamera;
  const lat = persp ? new THREE.PerspectiveCamera(c.fov, c.aspect, 1e-3, 1e9) : c.clone();
  lat.position.copy(e); lat.quaternion.copy(c.quaternion); lat.updateMatrixWorld(); if (!persp) { (lat as THREE.OrthographicCamera).near = -1e9; (lat as THREE.OrthographicCamera).far = 1e9; } lat.updateProjectionMatrix();
  let clipped = 0, worst = 0, worstZ = 0, zmin = Infinity, zmax = 0; const cut = new Set<string>();
  for (const p of parts) {
    if (p.b.containsPoint(e)) continue;
    for (const q of samples(p.b)) {
      const z = q.clone().sub(e).dot(f); if (persp && z <= 0) continue;
      const n = q.clone().project(lat); if (Math.abs(n.x) > 1 || Math.abs(n.y) > 1) continue;
      if (z < c.near || z > c.far) { clipped++; cut.add(p.id); continue; }
      zmin = Math.min(zmin, z); zmax = Math.max(zmax, z);
      const s = persp ? depthStep(z, c.near, c.far) : (c.far - c.near) / 2 ** 24;
      if (s > worst) { worst = s; worstZ = z; }
    }
  }
  return { clipped, cut: [...cut], worst, worstZ, zmin, zmax };
}
const fmt = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 1 ? x.toFixed(2) : x.toPrecision(2));

// 1 · 20 m bounds: 30 parts scattered over 20000 × 2500 × 20000 mm
const parts20: Box[] = [];
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let i = 0; i < 30; i++) parts20.push({ id: `p${i}`, b: new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(-10000 + 20000 * rnd(), 2500 * rnd(), -10000 + 20000 * rnd()), new THREE.Vector3(20 + 600 * rnd(), 20 + 600 * rnd(), 20 + 600 * rnd())) });
parts20.push({ id: 'corner-a', b: new THREE.Box3(new THREE.Vector3(-10000, 0, -10000), new THREE.Vector3(-9990, 10, -9990)) }, { id: 'corner-b', b: new THREE.Box3(new THREE.Vector3(9990, 2490, 9990), new THREE.Vector3(10000, 2500, 10000)) });
const bounds20 = parts20.reduce((b, p) => b.union(p.b), new THREE.Box3());
const centre = bounds20.getCenter(new THREE.Vector3()), R = bounds20.getSize(new THREE.Vector3()).length() / 2, fitDist = R / Math.sin(THREE.MathUtils.degToRad(20));
const dirs = [new THREE.Vector3(1, 0.4, 1.2), new THREE.Vector3(-1, 0.2, 0.1), new THREE.Vector3(0.1, 1, 0.05), new THREE.Vector3(0.3, -0.2, -1)].map((d) => d.normalize());
for (const ortho of [false, true]) for (const k of [1, 1.5, 3, 10, 40]) {
  let bad = 0, inFr = true, worst = 0;
  for (const d of dirs) {
    const c = cam(bounds20, parts20, centre.clone().addScaledVector(d, fitDist * k), centre, ortho), a = audit(c, parts20);
    bad += a.clipped; worst = Math.max(worst, a.worst);
    for (const p of parts20) for (const q of corners(p.b)) { const n = q.clone().project(c); if (Math.abs(n.x) > 1 || Math.abs(n.y) > 1 || n.z < -1 || n.z > 1) inFr = false; }
  }
  ok(bad === 0 && inFr && RESOLVE_K * worst <= PREC_MM, `${ortho ? 'ortho' : 'perspective'} · 20 m bounds · ${k} × fit distance (${(fitDist * k / 1000).toFixed(1)} m), 4 directions: every part corner in the frustum, 0 clipped samples, worst depth step ${worst.toExponential(1)} mm (resolves ${(RESOLVE_K * worst).toExponential(1)})`);
}
// inside the 20 m bounds, 2.5 m from targets near the middle and both ends: no in-view part clipped; the far side's
// precision is limited by far / near ≤ MAX_DEPTH_RATIO (a 20 m-deep view from inside cannot also resolve 0.06 mm 20 m away)
for (const ortho of [false, true]) {
  let bad = 0, ratio = 0, farStep = 0;
  for (const d of dirs) for (const t of [centre, new THREE.Vector3(-9000, 300, -9000), new THREE.Vector3(9500, 2000, 9500)]) {
    const c = cam(bounds20, parts20, t.clone().addScaledVector(d, 2500), t, ortho), a = audit(c, parts20);
    bad += a.clipped; if (!ortho) { ratio = Math.max(ratio, c.far / c.near); farStep = Math.max(farStep, depthStep(a.zmax, c.near, c.far)); }
  }
  ok(bad === 0 && ratio <= MAX_DEPTH_RATIO * 1.0001, `${ortho ? 'ortho' : 'perspective'} · eye inside the 20 m bounds (12 poses): 0 clipped samples${ortho ? '' : ` · far/near ≤ ${fmt(ratio)} · depth step at the farthest visible part ${farStep.toExponential(1)} mm (the limit of a 24-bit buffer at that depth range)`}`);
}

// 2 · close-ups and the eye just outside geometry with the target far behind (synthetic)
{
  const stool: Box[] = [{ id: 'seat', b: new THREE.Box3(new THREE.Vector3(-200, 560, -200), new THREE.Vector3(200, 600, 200)) }, { id: 'leg', b: new THREE.Box3(new THREE.Vector3(-200, 0, -200), new THREE.Vector3(-170, 560, -170)) }];
  const sb = stool.reduce((u, x) => u.union(x.b), new THREE.Box3());
  for (const [name, eye, t] of [['stool, 150 mm from the seat edge', new THREE.Vector3(0, 650, 350), new THREE.Vector3(0, 580, 200)], ['stool, 3 mm from the seat, target 40 m behind', new THREE.Vector3(0, 580, 203), new THREE.Vector3(0, 580, -40000)], ['stool, 30 mm from the seat, target 1 mm ahead', new THREE.Vector3(0, 580, 230), new THREE.Vector3(0, 580, 229)]] as const) {
    const c = cam(sb, stool, eye, t, false, 40, 1.6), a = audit(c, stool);
    ok(a.clipped === 0 && RESOLVE_K * a.worst <= PREC_MM, `${name}: near ${fmt(c.near)} · far ${fmt(c.far)} · clipped ${a.clipped} · worst depth step ${a.worst.toExponential(1)} mm (resolves ${(RESOLVE_K * a.worst).toExponential(1)})`);
  }
}

await initCSGNode();
// 3 · the app's own scene and clip code on Gauge's builds: appScene (ExtrudeView.buildParts' meshes, instancing, edge
// lines, the floor grid) → sceneClip (what ExtrudeView.syncClip runs: oriented part boxes, the grid, the exact surface
// distance of a part the eye is inside), then a headless render check (scripts/lib/raster.ts): the app pass (near / far
// clipping, 24-bit depth, LessEqual) against an unclipped float64 reference at a quarter of Gauge's 884 × 1152 canvas.
// Every pose must draw what the reference draws, near must stay in front of every fragment in the view, and near must
// meet the stated guarantee (src/clipPlanes.ts): near ≥ max(1, min(5, 0.9 · cosE · d)) with d the clearance below.
const W = 221, H = 288; // a quarter of the app pane (the projection, view offset included, is the pane's)
let PANE: Pane = APP_PANE;
const EDGE_NOISE_PX = 2;
type Pose = { name: string; pos: number[]; target: number[]; fov: number };
function scene(file: string) {
  const r = readImport(readFileSync(file, 'utf8'), { name: file });
  const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
  return appScene(sd.state.parts as PartDef[]);
}
/** the camera the app has for this pose: the pane's aspect and the view offset its panels give (scripts/lib/appPane.ts:
 * the app's insetsFrom → insetFrame, as ExtrudeView.refreshInsets) */
function camAt(P: Pose): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(P.fov, PANE.W / PANE.H, 5, 8000);
  c.position.set(P.pos[0], P.pos[1], P.pos[2]); c.lookAt(new THREE.Vector3(...P.target)); c.updateMatrixWorld(); applyPane(c, PANE);
  return c;
}
/** the exact distance from the eye to the nearest triangle of the whole scene (independent of sceneClip's boxes) */
function nearestSurface(s: AppScene, eye: THREE.Vector3): number {
  let d = Infinity; const m = new THREE.Matrix4();
  for (const { mesh, ids } of s.meshes) ids.forEach((_, i) => { const im = mesh as THREE.InstancedMesh; if (im.isInstancedMesh) { im.getMatrixAt(i, m); m.premultiply(mesh.matrixWorld); } else m.copy(mesh.matrixWorld); d = Math.min(d, geometryDistance(mesh.geometry, m, eye)); });
  return d;
}
/** the clearance the near guarantee is stated in, computed independently of sceneClip: per drawn part (one per
 * instance) and the grid, the distance from the eye to its oriented box (geometry box in the part's frame; part
 * matrices are rigid), or the exact surface distance when the box holds the eye (0 for the grid). Also the depth bound
 * src/clipPlanes.ts documents, over the same boxes (those wholly behind the eye skipped): per box, the exact surface
 * distance × cosE when it holds the eye, else max(its nearest corner's depth, its distance × cosE); the smallest. */
function clearance(s: AppScene, eye: THREE.Vector3, fwd?: THREE.Vector3, cosE = 1): { d: number; nearest: number } {
  let d = Infinity, nearest = Infinity; const m = new THREE.Matrix4(), inv = new THREE.Matrix4(), q = new THREE.Vector3(), w = new THREE.Vector3();
  const one = (g: THREE.BufferGeometry, mw: THREE.Matrix4, exact: boolean) => {
    if (!g.boundingBox) g.computeBoundingBox();
    q.copy(eye).applyMatrix4(inv.copy(mw).invert());
    const b = g.boundingBox!, inside = b.containsPoint(q), di = inside ? (exact ? geometryDistance(g, mw, eye) : 0) : b.distanceToPoint(q);
    d = Math.min(d, di);
    if (!fwd) return;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 8; i++) { w.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(mw).sub(eye); const z = w.dot(fwd); lo = Math.min(lo, z); hi = Math.max(hi, z); }
    if (hi <= 0) return;
    nearest = Math.min(nearest, inside ? di * cosE : Math.max(lo, di * cosE));
  };
  for (const { mesh, ids } of s.meshes) ids.forEach((_, i) => { const im = mesh as THREE.InstancedMesh; if (im.isInstancedMesh) { im.getMatrixAt(i, m); m.premultiply(mesh.matrixWorld); } else m.copy(mesh.matrixWorld); one(mesh.geometry, m, true); });
  s.grid.updateMatrixWorld(); one(s.grid.geometry, s.grid.matrixWorld, false);
  return { d, nearest };
}
/** cos of the widest ray angle of the app's frustum for this fov in the current pane, from the geometry of the shifted
 * window alone (scripts/lib/appPane.ts; not three's projection, not sceneClip.frustumCosEdge) */
function cosEdgeOf(c: THREE.PerspectiveCamera): number {
  const o = paneOffset(PANE, c.fov);
  return cosEdge(c.fov, PANE.W, PANE.H, o.offX, o.offY);
}
/** the near / far src/clipPlanes.ts documents, from a nearest bound: margin = max(10, 2 % of the bounds' half
 * diagonal), far = the bounds' far side + margin, near wants max(5, far / 1000, 2 % of the target distance), and is
 * nearest − margin when that is enough, else min(wanted, 0.9 · nearest), never under 1 or past 0.99 · far */
function documentedNear(s: AppScene, c: THREE.PerspectiveCamera, target: THREE.Vector3, nearest: number): { near: number; far: number } {
  const b = sceneBounds([s.partsRoot], s.grid), f = c.getWorldDirection(new THREE.Vector3()), e = c.position;
  let dmax = -Infinity; for (const q of corners(b)) dmax = Math.max(dmax, q.clone().sub(e).dot(f));
  const m = Math.max(10, 0.02 * (b.getSize(new THREE.Vector3()).length() / 2)), far = Math.max(dmax + m, 2 * m), want = Math.max(5, far / 1000, 0.02 * e.distanceTo(target));
  const near = !Number.isFinite(nearest) ? want : nearest - m >= want ? nearest - m : Math.min(want, 0.9 * nearest);
  return { near: Math.max(1, Math.min(near, 0.99 * far)), far };
}
function check(label: string, s: AppScene, list: Pose[], extra?: (P: Pose, c: THREE.PerspectiveCamera, r: ReturnType<typeof renderCheck>) => void) {
  for (const P of list) {
    const c = camAt(P), t = new THREE.Vector3(...P.target), k = sceneClip({ roots: [s.partsRoot], grid: s.grid, camera: c, target: t, ortho: false });
    c.near = k.near; c.far = k.far; c.updateProjectionMatrix();
    const r = renderCheck(s, c, W, H), ns = nearestSurface(s, c.position), cosE = cosEdgeOf(c), cl = clearance(s, c.position, c.getWorldDirection(new THREE.Vector3()), cosE), d = cl.d;
    // the view's bound and near are exactly the documented ones (cosE of the real, offset frustum; the grid; the inside
    // distance × cosE): Gauge r18e's M20 / M24 / M25 changed them without a visible fault
    const doc = documentedNear(s, c, t, cl.nearest), rel = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
    const exact = rel(k.nearest, cl.nearest) && rel(k.near, doc.near) && rel(k.far, doc.far) && rel(frustumCosEdge(c), cosE);
    exacts.push({ label: `${label} ${P.name}`, ok: exact, why: exact ? '' : `nearest ${k.nearest} vs ${cl.nearest}, near ${k.near} vs ${doc.near}, far ${k.far} vs ${doc.far}, cosE ${frustumCosEdge(c)} vs ${cosE}` });
    // the stated guarantee, and its plain form: near ≥ 5 mm whenever d ≥ 5 / (0.9 · cosE)
    const floor = Math.max(NEAR_HARD_MIN_MM, Math.min(5, 0.9 * cosE * d)), dFive = 5 / (0.9 * cosE);
    const floorOk = c.near >= floor * (1 - 1e-9) && (d < dFive || c.near >= 5 - 1e-9);
    claims.push({ label: `${label}${PANE === APP_PANE ? '' : ` (${PANE.name})`} ${P.name}`, near: c.near, d, ns, dFive, cosE });
    const step = r.zmax > 0 ? depthStep(r.zmax, c.near, c.far) : 0, sep = r.zmax > 0 ? resolvableSeparation(r.zmax, c.near) : 0;
    // fragments in front of near only where the 1 mm hard floor applies (geometry within 1 mm of the eye is the stated exception)
    const atFloor = c.near === NEAR_HARD_MIN_MM, nearOk = r.minFrag >= c.near || (atFloor && r.minFrag <= NEAR_HARD_MIN_MM * (1 + 1e-3));
    // ≤ EDGE_NOISE_PX stray pixels on a silhouette where faces meet (the two passes clip a triangle at different
    // planes, so its rasterised edge can move by a pixel); a clip or precision failure is thousands (r18b: 52 k / 134 at full size)
    const wrongOk = r.wrong - (atFloor ? r.wrongNear : 0) <= EDGE_NOISE_PX;
    ok(r.refDrawn > 0 && wrongOk && nearOk && floorOk && step <= sep && exact,
      `${label}${PANE === APP_PANE ? '' : ` (${PANE.name})`} ${P.name}: near ${fmt(c.near)}${exact ? ' (= the documented bound and rule)' : ` (NOT the documented rule: ${exacts[exacts.length - 1].why})`} (guaranteed ≥ ${fmt(floor)}; clearance ${fmt(d)}, ≥ 5 from ${fmt(dFive)}) · far ${fmt(c.far)} · nearest surface ${fmt(ns)} · inside ${k.inside} · drawn ${r.drawn} / reference ${r.refDrawn} px · wrong ${r.wrong}${r.wrongNear ? ` (${r.wrongNear} of them geometry within 1 mm of the eye, cut by the floor)` : ''}${r.coincident ? ` · ${r.coincident} px where two parts' faces touch (< 0.01 mm apart)` : ''} · nearest fragment ${fmt(r.minFrag)} · at the farthest drawn px (${fmt(r.zmax)}): step ${step.toExponential(2)} mm, resolves ${sep.toExponential(2)} mm`);
    extra?.(P, c, r);
  }
}
const claims: { label: string; near: number; d: number; ns: number; dFive: number; cosE: number }[] = [];
const exacts: { label: string; ok: boolean; why: string }[] = [];
const rb1 = scene('scripts/fixtures/design-json/gauge-r18b/qa-rb1-sleeve.tcf.json');
const sofa = scene('scripts/fixtures/design-json/gauge-r18c/qa-sofa-r17.tcf.json');
const bed = scene('scripts/fixtures/design-json/gauge-r18c/qa-bed-r17.tcf.json');
ok(rb1.meshes.some((m) => (m.mesh as THREE.InstancedMesh).isInstancedMesh), `rb1 scene has instanced groups (${rb1.meshes.length} meshes for ${rb1.meshes.reduce((n, m) => n + m.ids.length, 0)} parts)`);
// the sofa's raked stone panel is a rotated part: its world AABB holds Gauge's h5 eyes
{
  const g = sofa.meshes.find((m) => m.ids.includes('stone-panel-l'))!, b = g.mesh.geometry.boundingBox!.clone().applyMatrix4(g.mesh.matrixWorld);
  ok(b.containsPoint(new THREE.Vector3(-600, 700, -340)) && b.containsPoint(new THREE.Vector3(-600, 700, -370)), 'sofa stone-panel-l is rotated: its world AABB contains both h5 eyes (the r18c blank view)');
}
const sweep = (name: string, pos: number[], dir: number[], ts: number[], fov: number): Pose[] => ts.map((t) => ({ name: `${name}~t${t}`, pos, target: pos.map((x, i) => x + dir[i] * t), fov }));
const nz = (v: number[]) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
// Gauge r18c hard poses (qa/r18c/out/*-hard.json) and r18b stress / sweep poses (qa/r18b/out/*.json)
// Gauge r18d (qa/r18d/out/special-rb1.json): the eye inside the rb1 end block (a box inside the hollow sleeve: only the
// exact inside distance keeps the sleeve's inner wall; without it 0.92–1.0 M px were wrong in the app)
const R18D_RB1_SPECIAL: Pose[] = [
  { name: "S1-in-endblock-6.4mm-from-sleeve-wall +x~t1", pos: [-1069, 62.5, 535], target: [-1068.0002, 62.5, 535.019996], fov: 50 },
  { name: "S1-in-endblock-6.4mm-from-sleeve-wall +x~t3000", pos: [-1069, 62.5, 535], target: [1930.40018, 62.5, 594.988004], fov: 50 },
  { name: "S2-in-endblock-3mm-from-sleeve-wall +x~t1", pos: [-1065.6, 62.5, 535], target: [-1064.6002, 62.5, 535.019996], fov: 50 },
  { name: "S2-in-endblock-3mm-from-sleeve-wall +x~t3000", pos: [-1065.6, 62.5, 535], target: [1933.80018, 62.5, 594.988004], fov: 50 },
  { name: "S2b-in-endblock-3mm obl~t1", pos: [-1065.6, 62.5, 535], target: [-1064.769545, 62.749136, 535.498273], fov: 50 },
  { name: "S2b-in-endblock-3mm obl~t3000", pos: [-1065.6, 62.5, 535], target: [1425.764396, 809.909319, 2029.818637], fov: 50 },
  { name: "S4-in-endblock-8mm-above-floor down~t1", pos: [-1104, 8, 545], target: [-1103.950072, 7.001447, 545.019971], fov: 50 },
  { name: "S4-in-endblock-8mm-above-floor down~t3000", pos: [-1104, 8, 545], target: [-954.217028, -2987.659438, 604.913189], fov: 50 },
];
// Gauge r18d front6 poses: the eye 6 mm from the rb1 leg face shell and the sofa stone panel (near 4.6–4.7 mm)
const R18D_RB1_FRONT6: Pose[] = [
  { name: "leg-front-l-face-xo:front6 n+~t1", pos: [-1185.0012, 470.627, 535.0], target: [-1184.0014, 470.6458, 535.0], fov: 50 },
  { name: "leg-front-l-face-xo:front6 n+~t300", pos: [-1185.0012, 470.627, 535.0], target: [-885.0543, 476.27, 535.0], fov: 50 },
  { name: "leg-front-l-face-xo:front6 n-~t1", pos: [-1185.0012, 470.627, 535.0], target: [-1186.001, 470.6082, 535.0], fov: 50 },
  { name: "leg-front-l-face-xo:front6 n-~t300", pos: [-1185.0012, 470.627, 535.0], target: [-1484.9481, 464.984, 535.0], fov: 50 },
  { name: "leg-front-l-face-xo:front6 long~t1", pos: [-1185.0012, 470.627, 535.0], target: [-1185.018, 471.6268, 535.001], fov: 50 },
  { name: "leg-front-l-face-xo:front6 long~t300", pos: [-1185.0012, 470.627, 535.0], target: [-1190.0444, 770.5844, 535.3], fov: 50 },
  { name: "leg-front-l-face-xo:front6 obl45~t1", pos: [-1185.0012, 470.627, 535.0], target: [-1184.3075, 471.3472, 535.0], fov: 50 },
  { name: "leg-front-l-face-xo:front6 obl45~t300", pos: [-1185.0012, 470.627, 535.0], target: [-976.8969, 686.7117, 535.0], fov: 50 },
  { name: "leg-front-l-face-xo:front6 graze~t1", pos: [-1185.0012, 470.627, 535.0], target: [-1184.9681, 471.6264, 535.001], fov: 50 },
  { name: "leg-front-l-face-xo:front6 graze~t300", pos: [-1185.0012, 470.627, 535.0], target: [-1175.0592, 770.462, 535.3], fov: 50 },
  { name: "leg-front-l-face-xo:front6 tocentre~t1", pos: [-1185.0012, 470.627, 535.0], target: [-1184.0936, 470.718, 534.5902], fov: 50 },
  { name: "leg-front-l-face-xo:front6 tocentre~t300", pos: [-1185.0012, 470.627, 535.0], target: [-912.7103, 497.9246, 412.0671], fov: 50 },
];
const R18D_SOFA_FRONT6: Pose[] = [
  { name: "stone-panel-l:front6 n+~t1", pos: [-675.5, 714.8764, -396.4674], target: [-675.5, 715.152, -395.5061], fov: 50 },
  { name: "stone-panel-l:front6 n+~t300", pos: [-675.5, 714.8764, -396.4674], target: [-675.5, 797.5685, -108.0891], fov: 50 },
  { name: "stone-panel-l:front6 n-~t1", pos: [-675.5, 714.8764, -396.4674], target: [-675.5, 714.6008, -397.4287], fov: 50 },
  { name: "stone-panel-l:front6 n-~t300", pos: [-675.5, 714.8764, -396.4674], target: [-675.5, 632.1843, -684.8457], fov: 50 },
  { name: "stone-panel-l:front6 long~t1", pos: [-675.5, 714.8764, -396.4674], target: [-674.5, 714.8764, -396.4674], fov: 50 },
  { name: "stone-panel-l:front6 long~t300", pos: [-675.5, 714.8764, -396.4674], target: [-375.5, 714.8764, -396.4674], fov: 50 },
  { name: "stone-panel-l:front6 obl45~t1", pos: [-675.5, 714.8764, -396.4674], target: [-674.7929, 715.0713, -395.7877], fov: 50 },
  { name: "stone-panel-l:front6 obl45~t300", pos: [-675.5, 714.8764, -396.4674], target: [-463.3679, 773.3485, -192.5533], fov: 50 },
  { name: "stone-panel-l:front6 graze~t1", pos: [-675.5, 714.8764, -396.4674], target: [-674.5012, 714.8902, -396.4194], fov: 50 },
  { name: "stone-panel-l:front6 graze~t300", pos: [-675.5, 714.8764, -396.4674], target: [-375.8743, 719.0058, -382.0665], fov: 50 },
  { name: "stone-panel-l:front6 tocentre~t1", pos: [-675.5, 714.8764, -396.4674], target: [-674.6048, 714.6504, -396.0833], fov: 50 },
  { name: "stone-panel-l:front6 tocentre~t300", pos: [-675.5, 714.8764, -396.4674], target: [-406.9432, 647.0745, -281.2279], fov: 50 },
];
check('sofa', sofa, [
  ...sweep('h5-eye-in-panel-aabb', [-600, 700, -340], [0, 0, -1], [30, 3000, 10000], 50),
  ...sweep('h5b-eye-in-panel-aabb', [-600, 700, -370], [0, 0, -1], [20, 3000, 10000], 50),
  ...sweep('h2-graze-stonepanel', [-1000, 700, 600], nz([0.5547001962252291, 0, -0.8320502943378437]), [1, 3000], 30),
  ...sweep('h4-target-behind-slat', [-220, 700, -300], [0, 0, -1], [5, 300, 5000], 50),
  ...sweep('inside-back', [0, 600, 300], nz([0, 0.14142, -0.98995]), [1, 1000], 50),
  ...sweep('inside-arm', [200, 500, 0], nz([-0.99913, -0.04163, 0]), [1, 1000], 40),
  // r18d: 2 mm above the raked panel's world AABB but 147 mm from its oriented box and every other part: the guarantee
  // (near ≥ 5 here) holds only with oriented boxes (an AABB bound would give near ≈ 1.5 mm)
  ...sweep('r18d-above-panel-aabb', [-675.5, 988, -324], nz([0.4755, -0.5876, 0.6547]), [300, 3000], 50),
  ...R18D_SOFA_FRONT6.filter((P) => !/ n\+/.test(P.name)), // n+ looks away from the panel: nothing but the grid (test-gl-view)
  // r18e: the eye in the grid's plane, inside its extent: the grid's (flat) box holds the eye, so it bounds near at
  // 0 → the 1 mm floor (Gauge r18e M24, the grid's inside distance ignored, changed near here without a visible fault)
  { name: 'eye in the floor plane, 900 mm in front', pos: [0, 0, 900], target: [0, 200, 0], fov: 50 },
]);
{ // the r18b rule on the same pose (world AABBs, eye-containing boxes skipped): the render check sees the blank view
  const P = sweep('h5', [-600, 700, -340], [0, 0, -1], [3000], 50)[0], c = camAt(P), b = sceneBounds([sofa.partsRoot], sofa.grid), f = c.getWorldDirection(new THREE.Vector3());
  const aabbs = sofa.meshes.flatMap(({ mesh, ids }) => ids.map((_, i) => { const m = new THREE.Matrix4(), im = mesh as THREE.InstancedMesh; if (im.isInstancedMesh) { im.getMatrixAt(i, m); m.premultiply(mesh.matrixWorld); } else m.copy(mesh.matrixWorld); const w = mesh.geometry.boundingBox!.clone().applyMatrix4(m); return { min: w.min.toArray(), max: w.max.toArray(), inner: w.containsPoint(c.position) ? Infinity : undefined }; }));
  const k = clipPlanes({ min: b.min.toArray(), max: b.max.toArray(), parts: aabbs, cam: c.position.toArray(), forward: f.toArray(), ortho: false, targetDist: 3000, cosEdge: frustumCosEdge(c) });
  c.near = k.near; c.far = k.far; c.updateProjectionMatrix();
  const r = renderCheck(sofa, c, W, H);
  ok(r.wrong > 0.9 * r.refDrawn, `sofa h5 with r18b's AABB bound (eye-containing boxes skipped): near ${fmt(k.near)} · drawn ${r.drawn} / ${r.refDrawn} px — the check catches the blank view`);
}
check('rb1', rb1, [
  ...sweep('h1-eye1mm-beside-sleeve', [1124, 60, 598], nz([-1, 0, -0.028]), [1, 300, 3000], 40),
  ...sweep('h1-eye1p5mm-beside-sleeve', [1124, 60, 598.5], nz([-1, 0, -0.028]), [1, 3000], 40),
  ...sweep('h1-eye-in-top-stone1mm', [0, 1012, 95], [0, 0, -1], [1, 100, 3000], 60),
  ...sweep('h3-eye-on-top-surface', [0, 1016, 500], [0, 0, -1], [1, 3000], 50),
  ...sweep('h3-eye-0.3above-top', [0, 1016.3, 500], [0, 0, -1], [1, 3000], 50),
  ...sweep('h4-target-behind-sleeve', [-1124, 60, 599], [0, 0, -1], [2, 64, 3000], 50),
  ...sweep('h5-eye-in-leg-aabb', [-1060, 500, 700], nz([-0.135, -0.928, -0.348]), [1, 500, 5000], 40),
  ...sweep('inside-fl', [300, 420, -200], nz([-0.86701, -0.21919, 0.44751]), [1, 5, 20, 50, 200, 1000], 30),
  ...sweep('inside-far', [1000, 500, 300], nz([-0.91384, -0.18931, -0.35925]), [1, 1000], 25),
  ...sweep('outside-close', [-1500, 150, 900], nz([0.70717, -0.16927, -0.68648]), [1, 1000], 40),
  ...R18D_RB1_SPECIAL.filter((P) => !P.name.startsWith('S4')), // S4 looks down through the block's back faces at the grid only (test-gl-view)
  ...R18D_RB1_FRONT6,
], (P, c) => { if (P.name === 'h1-eye1mm-beside-sleeve~t300') ok(c.near === NEAR_HARD_MIN_MM, `rb1 ${P.name}: the 1 mm floor applies (near ${fmt(c.near)})`); });
// r18e: the widest frustum the app can have, the panels at their 60 % cap (view offset 265.2, 345.6 px)
PANE = PANES_CAP;
check('rb1', rb1, [...R18D_RB1_SPECIAL.filter((P) => /^S[12]/.test(P.name)), ...R18D_RB1_FRONT6.filter((P) => /~t300/.test(P.name))]);
check('sofa', sofa, R18D_SOFA_FRONT6.filter((P) => /~t300/.test(P.name) && !/ n\+/.test(P.name)));
PANE = APP_PANE;
{ // r18b's z-fight: the same view with near 0.09 mm (far / 20000 with the target 1 mm ahead): the check sees the fight
  const P = sweep('inside-fl', [300, 420, -200], nz([-0.86701, -0.21919, 0.44751]), [1], 30)[0], c = camAt(P);
  const k = sceneClip({ roots: [rb1.partsRoot], grid: rb1.grid, camera: c, target: new THREE.Vector3(...P.target), ortho: false });
  c.near = 0.09; c.far = k.far; c.updateProjectionMatrix();
  const r = renderCheck(rb1, c, W, H);
  ok(r.wrong > 10 * EDGE_NOISE_PX, `rb1 inside-fl~t1 with r18b's near 0.09 mm: ${r.wrong} wrong px (depth step ${depthStep(r.zmax, 0.09, k.far).toFixed(2)} mm at ${fmt(r.zmax)}) — the check catches the z-fight`);
}
check('bed', bed, [
  ...sweep('h2-graze-headstone-5deg', [0, 1100, -997.534], [0, 0, -1], [1, 3000], 40),
  ...sweep('h2-graze-side-stone', [-1007, 440, 1700], [0, 0, -1], [1, 3000], 30),
  ...sweep('h3-eye-on-headstone', [0, 1100, -1260], [1, 0, 0], [1, 3000], 60),
  ...sweep('h4-target-behind-headboard', [0, 1100, -1257], [0, 0, -1], [1, 3000], 60),
  ...sweep('h1-eye-in-backer-stone1mm', [0, 1100, -1269], [0, 0, 1], [1, 3000], 60),
  ...sweep('inside-head', [0, 800, 900], nz([0, 0.13695, -0.99058]), [1, 1000], 40),
  ...sweep('inside-side', [400, 700, 0], nz([-0.97230, -0.23373, 0]), [1, 1000], 40),
  ...sweep('fartarget', [0, 1100, -900], [0, 0, -1], [350, 3000, 15000], 50),
  ...sweep('fartarget2', [0, 400, 1450], [0, 0, -1], [300, 15000, 40000], 60),
  { name: 'fitted', pos: [4306.192, 881.281, 4892.306], target: [-26.0477, 687.2905, 3.1705], fov: 43.779 },
  { name: 'orbit-out ×4', pos: [-26.05 + 4 * 4332.24, 687.29 + 4 * 193.99, 3.17 + 4 * 4889.14], target: [-26.0477, 687.2905, 3.1705], fov: 43.779 },
]);
{ // the fixed 8000 mm far of ebf03b4 from the fitted pose (the r18 bug), for the record: the check sees the lost parts
  const P = { name: 'fitted', pos: [4306.192, 881.281, 4892.306], target: [-26.0477, 687.2905, 3.1705], fov: 43.779 }, c = camAt(P);
  c.near = 5; c.far = 8000; c.updateProjectionMatrix();
  const r = renderCheck(bed, c, W, H);
  ok(r.wrong > 0, `bed fitted with the old fixed 5 … 8000 mm: ${r.wrong} wrong px (the r18 far clip), now 0`);
}
{ // the near claim over every pose above, in its plain form, and the numbers the docs quote for the app's pane
  const five = claims.filter((x) => x.d >= x.dFive), under = claims.filter((x) => x.near < 5 - 1e-9);
  ok(five.every((x) => x.near >= 5 - 1e-9) && under.every((x) => x.d < x.dFive), `near claim: all ${five.length} poses with clearance ≥ 5 / (0.9 · cosE) have near ≥ 5 mm; the ${under.length} poses with near < 5 all have less clearance (e.g. ${[/^rb1 S1/, /^rb1 leg-front-l-face-xo:front6/, /^sofa stone-panel-l:front6/, /cap\) S1/].map((re) => under.find((x) => re.test(x.label))).filter((x) => !!x).map((x) => `${x.label}: near ${fmt(x.near)}, clearance ${fmt(x.d)} < ${fmt(x.dFive)}`).join('; ')})`);
  const s1 = claims.find((x) => /^rb1 S1.*t3000/.test(x.label))!, cap = claims.find((x) => /cap\) S1.*t3000/.test(x.label))!;
  const f6 = claims.filter((x) => /front6/.test(x.label) && !/cap\)/.test(x.label) && x.near < 5).map((x) => x.near);
  ok(Math.abs(s1.cosE - 0.8534) < 5e-5 && Math.abs(s1.near - 4.916) < 0.001 && Math.abs(s1.dFive - 6.51) < 0.005 && Math.abs(cap.cosE - 0.7285) < 5e-5 && Math.abs(cap.dFive - 7.63) < 0.005 && Math.min(...f6) >= 4.605 && Math.max(...f6) <= 4.725,
    `the numbers src/clipPlanes.ts quotes: app pane at fov 50 cosE ${s1.cosE.toFixed(4)}, S1 (clearance ${fmt(s1.d)}) near ${s1.near.toFixed(3)}, near ≥ 5 from ${s1.dFive.toFixed(2)} mm; panels at the cap cosE ${cap.cosE.toFixed(4)}, from ${cap.dFive.toFixed(2)} mm; front6 under 5: ${fmt(Math.min(...f6))}–${fmt(Math.max(...f6))}`);
  const bad = exacts.filter((x) => !x.ok);
  ok(bad.length === 0, `the view's nearest bound, near and far are exactly the documented ones on all ${exacts.length} poses (cosE of the offset frustum, the grid, the inside distance × cosE)${bad.length ? `: ${bad.slice(0, 3).map((x) => `${x.label}: ${x.why}`).join('; ')}` : ''}`);
}
console.log(`\nclip-planes: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
