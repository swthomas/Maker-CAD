/**
 * Render scene preparation shared by the glTF export (→ Blender / Cycles) and the realistic 3D view.
 * Pure three.js (no DOM), so node tests and the browser run the same code.
 *
 * Every item is re-oriented so its local X is its longest dimension, Y the width and Z the thickness (the "grain
 * frame"); the node matrix gets the inverse rotation so the world position is unchanged. Procedural wood in both
 * renderers then runs along local X, i.e. along each part's long axis, whatever way the part is modelled.
 * Box-projected UVs (in metres) are added in the same frame: u follows the grain on the long faces.
 */
import * as THREE from 'three';
import { appearanceForPart, DEFAULT_APPEARANCE, type LookPart } from './materials';

export interface RenderItem {
  id: string;
  name: string;
  /** local geometry (mm) */
  geometry: THREE.BufferGeometry;
  /** local → world (three.js Y-up, mm) */
  matrix: THREE.Matrix4;
  appearance: string;
  /** recliner part group (lever, slate…), for camera presets and close-ups */
  group?: string;
}
export interface PreparedItem extends Omit<RenderItem, 'geometry'> {
  /** non-indexed, grain-frame geometry with position (mm), normal and uv (metres, box projected) */
  geometry: THREE.BufferGeometry;
  /** grain frame → world (= matrix · R⁻¹) */
  matrix: THREE.Matrix4;
  /** grain frame rotation R (original local → grain frame) */
  grain: THREE.Matrix4;
  /** extents along the grain frame axes (mm): [length, width, thickness] */
  extent: [number, number, number];
}

/** Rotation taking the longest local axis to X, the middle one to Y and the shortest to Z (det +1). */
export function grainFrame(geometry: THREE.BufferGeometry): { R: THREE.Matrix4; extent: [number, number, number] } {
  geometry.computeBoundingBox();
  const s = geometry.boundingBox!.getSize(new THREE.Vector3());
  const ext = [s.x, s.y, s.z];
  const order = [0, 1, 2].sort((a, b) => ext[b] - ext[a] || a - b);
  const e = (i: number) => new THREE.Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0);
  // rows of R are the source axes that become X, Y, Z
  const rx = e(order[0]), ry = e(order[1]), rz = new THREE.Vector3().crossVectors(rx, ry);
  const R = new THREE.Matrix4().set(rx.x, rx.y, rx.z, 0, ry.x, ry.y, ry.z, 0, rz.x, rz.y, rz.z, 0, 0, 0, 0, 1);
  return { R, extent: [ext[order[0]], ext[order[1]], ext[order[2]]] };
}

/** Box-projected UVs in metres for a non-indexed geometry: by each triangle's dominant normal axis. */
export function boxUV(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    n.subVectors(b, a).cross(t.subVectors(c, a));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? a : k === 1 ? b : c;
      // long faces (normal ±Z or ±Y): u = along the grain (X); end grain (±X): u = Y
      const [u, v] = az >= ax && az >= ay ? [p.x, p.y] : ay >= ax ? [p.x, p.z] : [p.y, p.z];
      uv[(i + k) * 2] = u / 1000; uv[(i + k) * 2 + 1] = v / 1000;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export function prepareItem(it: RenderItem): PreparedItem {
  const { R, extent } = grainFrame(it.geometry);
  let g = it.geometry.clone().applyMatrix4(R);
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute('uv');
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  boxUV(g);
  const Rinv = R.clone().invert();
  return { ...it, geometry: g, matrix: it.matrix.clone().multiply(Rinv), grain: R, extent };
}

/** Recliner parts (posed) → render items with their default appearances (overrides by part id win). */
export interface PosedLike extends LookPart { name?: string; position: { x: number; y: number; z: number }; rotation: { x: number; y: number; z: number; w: number }; body?: string }
export function partMatrixOf(p: PosedLike): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(p.position.x, p.position.y, p.position.z), new THREE.Quaternion(p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w), new THREE.Vector3(1, 1, 1));
}
export function chairItems(parts: PosedLike[], geometryOf: (p: PosedLike) => THREE.BufferGeometry, overrides: Record<string, string> = {}): RenderItem[] {
  return parts.map((p) => ({ id: p.id, name: p.name ?? p.id, geometry: geometryOf(p), matrix: partMatrixOf(p), appearance: overrides[p.id] ?? appearanceForPart(p), group: p.body ?? p.id }));
}
/** World-space triangles → one item (STL meshes, kernel bodies already in world space). */
export function meshItem(id: string, name: string, position: Float32Array, matrix: THREE.Matrix4, appearance = DEFAULT_APPEARANCE, index?: Uint32Array | null): RenderItem {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  if (index) g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeVertexNormals();
  return { id, name, geometry: g, matrix, appearance };
}

/** World bounding box (mm) of prepared items. */
export function itemsBox(items: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const it of items) { it.geometry.computeBoundingBox(); box.union(it.geometry.boundingBox!.clone().applyMatrix4(it.matrix)); }
  return box;
}
