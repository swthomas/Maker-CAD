/** Regression tests for the Phase 2 browser bugs (Oct 13): kernel bodies in the scene graph + framing, ViewCube
 * face mapping and arrows, Fit keeps the direction, default hole placement, favicon. Node + three.js, no WebGL. */
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult } from '../src/kernel/mesh';
import { fillKernelGroup, kernelBox, kernelRootTransform } from '../src/kernel/sceneGroup';
import { cubeMatrix, FIRST_BODY_MARGIN, framePose, rotateStep, VIEW_DIRS, type ViewName } from '../src/viewMath';
import { FACES } from '../src/ui/viewCube';
import { defaultHolePoint, profileCentroid } from '../src/features/placement';
import type { Shape } from '../src/types';

let pass = 0, fail = 0;
const ok = (name: string, c: unknown, extra = '') => { if (c) { pass++; console.log(`ok   ${name}`); } else { fail++; console.log(`FAIL ${name} ${extra}`); } };
const near = (a: number, b: number, e = 1e-3) => Math.abs(a - b) <= e;
const rc = await loadKernelNode();
const plate: Shape[] = [{ id: 'r', kind: 'rect', x: 0, y: 0, w: 100, h: 60 }];
const out = meshResult(rc, evaluateTimeline(rc, plate, { features: [{ id: 'e', name: 'e', type: 'extrude', profile: 'r', depth: 19, op: 'new' }], params: {}, rollback: null }));

// ——— #1 kernel mesh reaches the scene graph, in the right place, and gets framed ———
{
  const scene = new THREE.Scene();
  const root = new THREE.Group(); kernelRootTransform(root); scene.add(root);
  fillKernelGroup(root, out);
  const meshes = root.children.filter((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh[];
  ok('kernel body → one THREE.Mesh in the scene, with triangles and edge lines', meshes.length === 1 && (meshes[0].geometry.index?.count ?? 0) > 30 && meshes[0].children.some((c) => (c as THREE.LineSegments).isLineSegments));
  const b = kernelBox(root)!;
  ok('kernel body sits on the sketch origin in scene coordinates (x 650…750, y 0…19 up, z −60…0)', !!b && near(b.min.x, 650) && near(b.max.x, 750) && near(b.min.y, 0) && near(b.max.y, 19) && near(b.min.z, -60) && near(b.max.z, 0), JSON.stringify(b));
  fillKernelGroup(root, out);
  ok('re-filling replaces (no duplicates)', root.children.length === 1);
  // The browser bug: the camera stayed framed on the recliner / imported model, so the body was off-screen.
  const cam = new THREE.PerspectiveCamera(40, 0.75, 5, 8000);
  const inView = (c: THREE.PerspectiveCamera, box: THREE.Box3) => {
    c.updateMatrixWorld(); c.updateProjectionMatrix();
    const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
    const pts = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
    return pts.every((p) => fr.containsPoint(p));
  };
  cam.position.set(1280, 860, 1560); cam.lookAt(0, 430, 40);
  ok('(the bug) the start-up camera does not show the whole body', !inView(cam, b));
  for (const v of ['home', 'iso', 'front', 'right', 'top'] as ViewName[]) {
    const pose = framePose(b, new THREE.Vector3(...VIEW_DIRS[v]), cam.fov, cam.aspect);
    cam.position.copy(pose.position); cam.up.set(0, 1, 0); cam.lookAt(pose.target);
    ok(`framePose(${v}) puts every corner of the body inside the frustum (tall pane)`, inView(cam, b));
  }
  fillKernelGroup(root, null);
  ok('empty timeline clears the kernel group', root.children.length === 0 && kernelBox(root) === null);
}

// ——— #2 ViewCube: each face button faces the viewer in its own view; FRONT ≠ RIGHT; arrows reach hidden faces ———
{
  const normalOf = (tf: string) => {
    const n = new THREE.Vector3(0, 0, 1);
    const m = /rotate([XY])\((-?\d+)deg\)/.exec(tf);
    if (m) n.applyAxisAngle(m[1] === 'X' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), (+m[2] * Math.PI) / 180);
    return n; // CSS frame (Y down): rotateX(+a) tilts the normal towards −Y (up on screen)
  };
  const want: Record<string, [number, number, number]> = { front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, -1, 0], bottom: [0, 1, 0] };
  for (const [name, , tf] of FACES) { const n = normalOf(tf); ok(`CSS face ${name} is placed on the ${name} side`, n.distanceTo(new THREE.Vector3(...want[name])) < 1e-6, n.toArray().join(',')); }
  for (const [name, , tf] of FACES) {
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(...VIEW_DIRS[name]).multiplyScalar(100); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0);
    const m = cubeMatrix(cam.quaternion), n = normalOf(tf);
    const z = m[2] * n.x + m[6] * n.y + m[10] * n.z;
    ok(`${name} view → the ${name.toUpperCase()} face points at the viewer`, z > 0.999, String(z));
  }
  ok('FRONT is +Z, RIGHT is +X, TOP is +Y (distinct directions)', VIEW_DIRS.front.join() === '0,0,1' && VIEW_DIRS.right.join() === '1,0,0' && VIEW_DIRS.top[1] === 1);
  const f = new THREE.Vector3(0, 0, 100);
  ok('in FRONT view the RIGHT face is edge-on (why clicking it did nothing) → ▶ arrow goes to RIGHT', (() => { const cam = new THREE.PerspectiveCamera(); cam.position.copy(f); cam.lookAt(0, 0, 0); const m = cubeMatrix(cam.quaternion); return Math.abs(m[2]) < 1e-9 && rotateStep(f, 'right').normalize().distanceTo(new THREE.Vector3(1, 0, 0)) < 1e-9; })());
  ok('◀ from FRONT → LEFT, ▲ → TOP (not flipped over the pole)', rotateStep(f, 'left').normalize().distanceTo(new THREE.Vector3(-1, 0, 0)) < 1e-9 && rotateStep(f, 'up').normalize().y > 0.9999 && rotateStep(rotateStep(f, 'up'), 'up').normalize().y > 0.9999);
}

// ——— first body framing leaves room (steering #6) ———
{
  const box = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 20, 60));
  const d = new THREE.Vector3(1, 1, 1);
  const tight = framePose(box, d, 40, 1).position.distanceTo(box.getCenter(new THREE.Vector3()));
  const roomy = framePose(box, d, 40, 1, FIRST_BODY_MARGIN).position.distanceTo(box.getCenter(new THREE.Vector3()));
  ok('first-body framing margin ≥ 1.5× the sphere fit (was 1.1×)', FIRST_BODY_MARGIN >= 1.5 && roomy / tight > 1.35);
  ok('frameKernel uses FIRST_BODY_MARGIN', readFileSync('src/extrudeView.ts', 'utf8').includes('this.controls.target), FIRST_BODY_MARGIN)'));
}
// ——— #3 Fit keeps the current direction ———
{
  const box = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 20, 60));
  const iso = new THREE.Vector3(1, 1, 1);
  const p = framePose(box, iso.clone().multiplyScalar(5000), 40, 1.5);
  ok('Fit after Iso stays iso (only distance changes)', p.position.clone().sub(p.target).normalize().distanceTo(iso.clone().normalize()) < 1e-9);
  const src = readFileSync('src/main.ts', 'utf8');
  ok('ViewCube Fit is wired to view3d.fit(), not a preset view', /fit: \(\) => view3d\.fit\(\)/.test(src) && !/fit: \(\) => view3d\.setView/.test(src));
}

// ——— #4 default hole position ———
{
  ok('rect centroid', JSON.stringify(profileCentroid(plate, 'r')) === '{"x":50,"y":30}');
  const L: Shape[] = [[0, 0, 60, 0], [60, 0, 60, 20], [60, 20, 20, 20], [20, 20, 20, 60], [20, 60, 0, 60], [0, 60, 0, 0]].map(([ax, ay, bx, by], i) => ({ id: `l${i}`, kind: 'line', a: { x: ax, y: ay }, b: { x: bx, y: by } }));
  const c = profileCentroid(L, 'l2')!; // L-shape: area 2000, centroid (22, 22)
  ok('closed line chain → area centroid', near(c.x, 22) && near(c.y, 22), JSON.stringify(c));
  ok('no selection → centroid of the first extrude’s profile (not 0,0)', JSON.stringify(defaultHolePoint([...plate, { id: 'k', kind: 'circle', cx: 300, cy: 0, r: 3 }], [], [{ id: 'e', name: 'e', type: 'extrude', profile: 'r', depth: 5, op: 'new' }])) === '{"x":50,"y":30}');
  ok('a selected profile wins', JSON.stringify(defaultHolePoint([...plate, { id: 'q', kind: 'rect', x: 200, y: 0, w: 10, h: 10 }], ['q'], [])) === '{"x":205,"y":5}');
}

// ——— #5 favicon ———
{
  const ico = existsSync('public/favicon.ico') ? readFileSync('public/favicon.ico') : Buffer.alloc(0);
  ok('public/favicon.ico is a valid ICO (served at /favicon.ico)', ico.length > 100 && ico.readUInt16LE(0) === 0 && ico.readUInt16LE(2) === 1 && ico.readUInt16LE(4) >= 1);
  ok('index.html links the icon', /rel="icon" href="\/favicon\.ico"/.test(readFileSync('index.html', 'utf8')));
}
console.log(`view/scene regressions: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
