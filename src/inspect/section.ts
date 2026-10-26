/** Section view: bodies cut by a plane with manifold-3d (trimByPlane keeps a closed solid, so the cut is capped);
 * cap triangles (lying on the plane) are flagged so the view can hatch / colour them. Kernel frame, mm. */
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { weld } from '../assembly/interference';

export type Axis = 'X' | 'Y' | 'Z';
export interface SectionPlane { axis: Axis; offset: number; flip: boolean }
export interface SectionMesh { id: string; position: Float32Array; index: Uint32Array; cap: Uint8Array; capArea: number }
export const axisVec = (a: Axis): [number, number, number] => (a === 'X' ? [1, 0, 0] : a === 'Y' ? [0, 1, 0] : [0, 0, 1]);
/** Normal of the kept side: material on the −normal side… flipped keeps the other half. trimByPlane keeps the part
 * in the direction of `normal`, so we keep offset ≤ n·p (beyond the plane) unless flipped. */
export function planeNormal(p: SectionPlane): [number, number, number] { const n = axisVec(p.axis); return p.flip ? n : [-n[0], -n[1], -n[2]]; }

/** Cut one body; null when it isn't a closed solid. Empty result (all of it trimmed away) has no triangles. */
export function sectionBody(M: ManifoldToplevel, b: { id: string; position: Float32Array; index: Uint32Array }, plane: SectionPlane): SectionMesh | null {
  const solid = solidOf(M, b);
  if (!solid) return null;
  const r = sectionSolid(solid, b.id, plane);
  solid.delete();
  return r;
}
/** Closed manifold of a kernel mesh (caller deletes it), or null. */
export function solidOf(M: ManifoldToplevel, b: { position: Float32Array; index: Uint32Array }): Manifold | null {
  try {
    const w = weld(b.position, b.index);
    const mesh = new M.Mesh({ numProp: 3, vertProperties: w.vert, triVerts: w.tri });
    mesh.merge();
    const s = new M.Manifold(mesh);
    return s.isEmpty() ? null : s;
  } catch { return null; }
}
/** Cut an already-built solid (cached by the caller while the plane moves). */
export function sectionSolid(solid: Manifold, id: string, plane: SectionPlane): SectionMesh {
  const b = { id };
  const n = planeNormal(plane), off = plane.flip ? plane.offset : -plane.offset;
  const cut = solid.trimByPlane(n, off);
  const m = cut.getMesh();
  cut.delete();
  const position = new Float32Array(m.vertProperties.length / m.numProp * 3);
  for (let i = 0, j = 0; i < m.vertProperties.length; i += m.numProp, j += 3) { position[j] = m.vertProperties[i]; position[j + 1] = m.vertProperties[i + 1]; position[j + 2] = m.vertProperties[i + 2]; }
  const index = new Uint32Array(m.triVerts);
  const cap = new Uint8Array(index.length / 3), k = axisVec(plane.axis).indexOf(1);
  let capArea = 0;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b2 = index[t + 1] * 3, c = index[t + 2] * 3;
    if ([a, b2, c].every((v) => Math.abs(position[v + k] - plane.offset) < 1e-3)) {
      cap[t / 3] = 1;
      const ux = position[b2] - position[a], uy = position[b2 + 1] - position[a + 1], uz = position[b2 + 2] - position[a + 2];
      const vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
      capArea += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    }
  }
  return { id: b.id, position, index, cap, capArea };
}
/** Range for the offset slider: the bodies' extent along the axis, padded a little. */
export function sectionRange(bodies: { bbox: number[] }[], axis: Axis): [number, number] {
  const k = axisVec(axis).indexOf(1);
  if (!bodies.length) return [-100, 100];
  const lo = Math.min(...bodies.map((b) => b.bbox[k])), hi = Math.max(...bodies.map((b) => b.bbox[k + 3]));
  return [Math.floor(lo - 1), Math.ceil(hi + 1)];
}
