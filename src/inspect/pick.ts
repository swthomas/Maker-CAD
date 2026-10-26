/** 3D picking for Measure (and later tools): ray → vertex / B-rep edge / B-rep face of a kernel body, returned in
 * the kernel frame (Z-up, mm). Works on plain three.js objects, so it runs headless in Node tests. */
import * as THREE from 'three';
import type { BodyMesh } from '../kernel/mesh';
import type { Pick, V3 } from './measure';

export interface PickOpts { vertexPx?: number; edgePx?: number; filter?: 'any' | 'point' | 'edge' | 'face' }
const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];

/** Triangles (3 vertices + normals each) of B-rep face `faceId`, in the object's local frame. */
export function faceTriangles(b: BodyMesh, faceId: number): { tri: V3[]; nrm: V3[] } {
  const tri: V3[] = [], nrm: V3[] = [], g = b.faceGroups;
  if (!g) return { tri, nrm };
  for (let k = 0; k < g.length; k += 3) {
    if (g[k + 2] !== faceId) continue;
    for (let i = g[k]; i < g[k] + g[k + 1]; i++) { const v = b.index[i] * 3; tri.push([b.position[v], b.position[v + 1], b.position[v + 2]]); nrm.push([b.normal[v], b.normal[v + 1], b.normal[v + 2]]); }
  }
  return { tri, nrm };
}
/** B-rep face of triangle `t` (index into triangles). */
export function faceOfTriangle(b: BodyMesh, t: number): number {
  const g = b.faceGroups, i = t * 3;
  if (g) for (let k = 0; k < g.length; k += 3) if (i >= g[k] && i < g[k] + g[k + 1]) return g[k + 2];
  return -1;
}
/** Polylines of every B-rep edge (local frame): edgeId → points. */
export function edgePolylines(b: BodyMesh): Map<number, V3[]> {
  const m = new Map<number, V3[]>(), g = b.edgeGroups, e = b.edges;
  if (!g) return m;
  for (let k = 0; k < g.length; k += 3) {
    const pts: V3[] = [];
    for (let v = g[k]; v + 1 < g[k] + g[k + 1]; v += 2) { // start / count are in points; segments are point pairs
      const i = v * 3;
      const a: V3 = [e[i], e[i + 1], e[i + 2]], c: V3 = [e[i + 3], e[i + 4], e[i + 5]];
      if (!pts.length) pts.push(a);
      pts.push(c);
    }
    if (pts.length) m.set(g[k + 2], pts);
  }
  return m;
}

/** Pick under normalised device coords `ndc` (−1…1). `size` is the canvas in px (for the snap radii);
 * `toKernel` maps world → kernel frame (inverse of the kernel root's world matrix). */
export function pick3d(camera: THREE.Camera, objects: THREE.Object3D[], ndc: { x: number; y: number }, size: { w: number; h: number }, toKernel: THREE.Matrix4, o: PickOpts = {}): Pick | null {
  const vpx = o.vertexPx ?? 9, epx = o.edgePx ?? 7, filter = o.filter ?? 'any';
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const meshes = objects.filter((x) => (x as THREE.Mesh).isMesh && x.userData.bodyMesh && x.visible);
  const hits = rc.intersectObjects(meshes, false);
  const hit = hits[0];
  const toPx = (w: THREE.Vector3) => { const p = w.clone().project(camera); return { x: ((p.x + 1) / 2) * size.w, y: ((1 - p.y) / 2) * size.h, z: p.z }; };
  const cur = { x: ((ndc.x + 1) / 2) * size.w, y: ((1 - ndc.y) / 2) * size.h };
  const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const hitDist = hit ? hit.distance : Infinity;
  // edges / vertices of the hit body first (or of every body when the ray misses), not hidden behind the hit face
  let bestV: { d: number; p: THREE.Vector3; obj: THREE.Object3D } | null = null;
  let bestE: { d: number; id: number; obj: THREE.Object3D; p: THREE.Vector3 } | null = null;
  for (const obj of hit ? [hit.object] : meshes) {
    const b = obj.userData.bodyMesh as BodyMesh;
    obj.updateWorldMatrix(true, false);
    const mw = obj.matrixWorld;
    const visible = (w: THREE.Vector3) => !hit || w.distanceTo(camPos) <= hitDist + Math.max(0.5, hitDist * 0.004);
    for (const [id, pts] of edgePolylines(b)) {
      const W = pts.map((p) => new THREE.Vector3(...p).applyMatrix4(mw)), S = W.map(toPx);
      for (const k of [0, W.length - 1]) { const d = Math.hypot(S[k].x - cur.x, S[k].y - cur.y); if (d < vpx && visible(W[k]) && (!bestV || d < bestV.d)) bestV = { d, p: W[k], obj }; }
      for (let i = 1; i < S.length; i++) {
        const ax = S[i - 1].x, ay = S[i - 1].y, bx = S[i].x, by = S[i].y, l2 = (bx - ax) ** 2 + (by - ay) ** 2;
        const t = l2 ? Math.min(1, Math.max(0, ((cur.x - ax) * (bx - ax) + (cur.y - ay) * (by - ay)) / l2)) : 0;
        const d = Math.hypot(ax + t * (bx - ax) - cur.x, ay + t * (by - ay) - cur.y);
        const w = W[i - 1].clone().lerp(W[i], t);
        if (d < epx && visible(w) && (!bestE || d < bestE.d)) bestE = { d, id, obj, p: w };
      }
    }
  }
  const K = (obj: THREE.Object3D) => new THREE.Matrix4().multiplyMatrices(toKernel, obj.matrixWorld);
  const tk = (p: V3, m: THREE.Matrix4) => v3(new THREE.Vector3(...p).applyMatrix4(m));
  const body = (obj: THREE.Object3D) => (obj.userData.instance as string | undefined) ?? (obj.userData.bodyMesh as BodyMesh).id;
  if (bestV && (filter === 'any' || filter === 'point')) return { kind: 'point', body: body(bestV.obj), p: v3(bestV.p.clone().applyMatrix4(toKernel)) };
  if (bestE && (filter === 'any' || filter === 'edge')) {
    const m = K(bestE.obj), pts = edgePolylines(bestE.obj.userData.bodyMesh).get(bestE.id)!;
    return { kind: 'edge', body: body(bestE.obj), edge: bestE.id, pts: pts.map((p) => tk(p, m)), p: v3(bestE.p.clone().applyMatrix4(toKernel)) };
  }
  if (hit && hit.faceIndex != null && (filter === 'any' || filter === 'face')) {
    const b = hit.object.userData.bodyMesh as BodyMesh, face = faceOfTriangle(b, hit.faceIndex), m = K(hit.object);
    const { tri, nrm } = faceTriangles(b, face), nm = new THREE.Matrix3().getNormalMatrix(m);
    return { kind: 'face', body: body(hit.object), face, tri: tri.map((p) => tk(p, m)), nrm: nrm.map((n) => v3(new THREE.Vector3(...n).applyMatrix3(nm).normalize())), p: v3(hit.point.clone().applyMatrix4(toKernel)) };
  }
  return null;
}
