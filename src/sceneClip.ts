/**
 * The scene side of the clip planes (Gauge r18c): what ExtrudeView.syncClip hands clipPlanes() before every render,
 * kept free of the DOM / renderer so scripts/test-clip-planes.mts runs exactly this code on a scene built like the
 * app's (parts meshes, instanced groups, edge lines and the floor grid).
 *
 * - bounds: every visible root's world box, plus the grid when it is shown (far must reach the grid's far corner).
 * - part boxes: one ORIENTED box per drawn mesh / instance, its geometry's local bounding box under its world matrix
 *   (r18b used world AABBs: a part rotated −16° (the sofa's raked stone panel) has an AABB that swallows the space in
 *   front of it, so an eye 59 mm in front of the panel was "inside" it, the panel was skipped and near passed it: blank).
 * - eye inside an oriented box: the part's own surface can be anywhere around the eye, so its bound is the exact
 *   distance from the eye to the nearest of its triangles (`inner`), never a skip. For a convex part that is the
 *   nearest face; for a ring / L / pocketed part it is the nearest inner wall.
 */
import * as THREE from 'three';
import { clipPlanes, type Clip, type ClipPart } from './clipPlanes';

/** the floor grid the 3D view shows (one constructor for the app and the tests) */
export function makeGrid(): THREE.GridHelper { return new THREE.GridHelper(2400, 24, 0x3a4250, 0x2a3038); }

const tri = new THREE.Triangle(), pa = new THREE.Vector3(), pb = new THREE.Vector3(), pc = new THREE.Vector3(), q = new THREE.Vector3();
/** exact distance from `eye` to the nearest triangle of `g` placed by `m` (world units) */
export function geometryDistance(g: THREE.BufferGeometry, m: THREE.Matrix4, eye: THREE.Vector3): number {
  const pos = g.getAttribute('position'), idx = g.index;
  if (!pos) return Infinity;
  const n = idx ? idx.count : pos.count;
  let best = Infinity;
  for (let t = 0; t + 2 < n; t += 3) {
    const a = idx ? idx.getX(t) : t, b = idx ? idx.getX(t + 1) : t + 1, c = idx ? idx.getX(t + 2) : t + 2;
    pa.fromBufferAttribute(pos, a).applyMatrix4(m); pb.fromBufferAttribute(pos, b).applyMatrix4(m); pc.fromBufferAttribute(pos, c).applyMatrix4(m);
    tri.set(pa, pb, pc).closestPointToPoint(eye, q);
    best = Math.min(best, q.distanceTo(eye));
  }
  return best;
}

const ax = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], ctr = new THREE.Vector3(), sz = new THREE.Vector3(), lc = new THREE.Vector3();
/** the oriented box of a local box under m: centre, unit axes, half extents. A sheared matrix (non-orthogonal axes)
 * falls back to its world AABB, which contains the parallelepiped, so distances stay lower bounds. */
export function orientedBox(b: THREE.Box3, m: THREE.Matrix4): ClipPart {
  b.getCenter(lc); b.getSize(sz);
  m.extractBasis(ax[0], ax[1], ax[2]);
  const len = ax.map((a) => a.length());
  const ortho = len.every((l) => l > 0) && Math.abs(ax[0].dot(ax[1])) <= 1e-6 * len[0] * len[1] && Math.abs(ax[1].dot(ax[2])) <= 1e-6 * len[1] * len[2] && Math.abs(ax[0].dot(ax[2])) <= 1e-6 * len[0] * len[2];
  if (!ortho) { const w = b.clone().applyMatrix4(m); return { min: w.min.toArray(), max: w.max.toArray() }; }
  ctr.copy(lc).applyMatrix4(m);
  return { c: ctr.toArray(), axes: ax.map((a, i) => a.clone().divideScalar(len[i]).toArray()) as ClipPart['axes'], half: [sz.x / 2 * len[0], sz.y / 2 * len[1], sz.z / 2 * len[2]] };
}
const inObb = (p: ClipPart, e: THREE.Vector3): boolean => {
  if (!p.c || !p.axes || !p.half) return e.x >= p.min![0] && e.x <= p.max![0] && e.y >= p.min![1] && e.y <= p.max![1] && e.z >= p.min![2] && e.z <= p.max![2];
  for (let i = 0; i < 3; i++) { const a = p.axes[i]; if (Math.abs((e.x - p.c[0]) * a[0] + (e.y - p.c[1]) * a[1] + (e.z - p.c[2]) * a[2]) > p.half[i]) return false; }
  return true;
};

/** one oriented box per visible mesh / instance under roots; `inner` (exact surface distance) for boxes holding the eye */
export function sceneClipParts(roots: THREE.Object3D[], eye: THREE.Vector3): ClipPart[] {
  const out: ClipPart[] = [], m = new THREE.Matrix4();
  for (const root of roots) {
    if (!root.visible) continue;
    root.updateMatrixWorld();
    root.traverseVisible((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (!(o as THREE.Mesh).isMesh || !g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      const im = o as THREE.InstancedMesh, add = (mw: THREE.Matrix4) => {
        const p = orientedBox(g.boundingBox!, mw);
        if (inObb(p, eye)) p.inner = geometryDistance(g, mw, eye);
        out.push(p);
      };
      if (im.isInstancedMesh) for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); m.premultiply(o.matrixWorld); add(m); }
      else add(o.matrixWorld);
    });
  }
  return out;
}
/** the grid as a part too (a flat box): near must not pass the floor lines either */
function gridPart(grid: THREE.Object3D, eye: THREE.Vector3): ClipPart {
  const g = (grid as THREE.LineSegments).geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  grid.updateMatrixWorld();
  const p = orientedBox(g.boundingBox!, grid.matrixWorld);
  if (inObb(p, eye)) p.inner = 0;
  return p;
}

/** world bounds of the visible roots (+ the grid when shown); a default box when empty */
export function sceneBounds(roots: THREE.Object3D[], grid?: THREE.Object3D | null): THREE.Box3 {
  const box = new THREE.Box3();
  for (const root of roots) if (root.visible && root.children.length) box.expandByObject(root);
  if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 100, 0), new THREE.Vector3(400, 200, 400));
  if (grid?.visible) box.expandByObject(grid);
  return box;
}

/** cos of the angle between the view axis and the frustum's widest corner ray (view offset / insets included) */
export function frustumCosEdge(cam: THREE.Camera & { projectionMatrixInverse: THREE.Matrix4 }): number {
  let c = 1;
  const v = new THREE.Vector3();
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { v.set(x, y, 0.5).applyMatrix4(cam.projectionMatrixInverse); c = Math.min(c, -v.z / v.length()); }
  return c;
}

/** the near / far the view sets for `cam` (perspective, or ortho when `ortho`) over `roots` (+ `grid`) */
export function sceneClip(o: { roots: THREE.Object3D[]; grid?: THREE.Object3D | null; camera: THREE.PerspectiveCamera | THREE.OrthographicCamera; target?: THREE.Vector3; ortho: boolean }): Clip {
  const cam = o.camera, box = sceneBounds(o.roots, o.grid);
  cam.updateMatrixWorld();
  const f = new THREE.Vector3(); cam.getWorldDirection(f);
  return clipPlanes({ min: box.min.toArray(), max: box.max.toArray(), parts: o.ortho ? undefined : [...sceneClipParts(o.roots, cam.position), ...(o.grid?.visible ? [gridPart(o.grid, cam.position)] : [])], cam: cam.position.toArray(), forward: f.toArray(), ortho: o.ortho, targetDist: o.target ? cam.position.distanceTo(o.target) : 0, cosEdge: frustumCosEdge(cam) });
}
