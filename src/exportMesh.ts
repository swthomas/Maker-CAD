/**
 * Shared scene → triangle code used by the 3D view, the in-app STL download, and scripts/export-samples.ts.
 * Pure three.js geometry (no DOM), so it runs identically in the browser and in node.
 */
import * as THREE from 'three';
import { decoGeometry, type DecoPart } from './decoGeometry';
import type { PosedPart } from './recliner';
import type { Solid } from './types';

/** Where the sketch origin sits in the 3D scene (beside the chair, so solids don't land inside it). */
export const SKETCH_ORIGIN_3D = { x: 650, z: 0 };
export const CYL_SEGMENTS_SOLID = 48;
export const CYL_SEGMENTS_PART = 20;

export function solidGeometry(s: Solid): THREE.BufferGeometry {
  return s.kind === 'box'
    ? new THREE.BoxGeometry(s.width, s.depth, s.height)
    : new THREE.CylinderGeometry(s.width / 2, s.width / 2, s.depth, CYL_SEGMENTS_SOLID);
}

/** Sketch plane = ground (XZ). Sketch +X → world +X, sketch +Y (up on screen) → world −Z, extrude along +Y. */
export function solidPosition(s: Solid): THREE.Vector3 {
  return new THREE.Vector3(SKETCH_ORIGIN_3D.x + s.cx, s.depth / 2, SKETCH_ORIGIN_3D.z - s.cy);
}

export function partGeometry(part: PosedPart): THREE.BufferGeometry {
  if ((part as DecoPart).deco) return decoGeometry(part as DecoPart); // rev 7-P sculpted parts only; rev 7 parts never carry deco
  return part.kind === 'box'
    ? new THREE.BoxGeometry(part.size.x, part.size.y, part.size.z)
    : new THREE.CylinderGeometry(part.size.x, part.size.x, part.size.y, CYL_SEGMENTS_PART);
}

export interface ExportItem {
  name: string;
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
}

export function sceneItems(solids: Solid[], chairParts: PosedPart[] | null): ExportItem[] {
  const items: ExportItem[] = [];
  for (const s of solids) {
    items.push({ name: s.id, geometry: solidGeometry(s), matrix: new THREE.Matrix4().makeTranslation(solidPosition(s)) });
  }
  for (const p of chairParts ?? []) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(p.position.x, p.position.y, p.position.z),
      new THREE.Quaternion(p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w),
      new THREE.Vector3(1, 1, 1),
    );
    items.push({ name: p.id, geometry: partGeometry(p), matrix: m });
  }
  return items;
}

/** World-space triangles (9 floats each, three.js Y-up, mm). Zero-area triangles are dropped. */
export function trianglesOf(items: ExportItem[]): Float32Array {
  const out: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  for (const it of items) {
    const pos = it.geometry.getAttribute('position');
    const idx = it.geometry.getIndex();
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(it.matrix);
      b.fromBufferAttribute(pos, i1).applyMatrix4(it.matrix);
      c.fromBufferAttribute(pos, i2).applyMatrix4(it.matrix);
      if (ab.subVectors(b, a).cross(ac.subVectors(c, a)).lengthSq() < 1e-12) continue;
      out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    }
  }
  return new Float32Array(out);
}
