/** Mass properties of closed triangle meshes (kernel frame, mm): divergence-theorem volume, centre of gravity and
 * bounding box; mass from a density in kg/m³. */
import { materialById } from './materials';

export interface MassProps { volume: number; mass: number; cog: [number, number, number]; bbox: [number, number, number, number, number, number] }

/** Signed volume (mm³) and volume centroid of a closed, outward-wound mesh. */
export function meshVolume(position: ArrayLike<number>, index: ArrayLike<number>): { volume: number; centroid: [number, number, number] } {
  let v = 0, cx = 0, cy = 0, cz = 0;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ax = position[a], ay = position[a + 1], az = position[a + 2], bx = position[b], by = position[b + 1], bz = position[b + 2], qx = position[c], qy = position[c + 1], qz = position[c + 2];
    const d = (ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx)) / 6; // tetra with the origin
    v += d; cx += d * (ax + bx + qx) / 4; cy += d * (ay + by + qy) / 4; cz += d * (az + bz + qz) / 4;
  }
  return { volume: v, centroid: v ? [cx / v, cy / v, cz / v] : [0, 0, 0] };
}

export function meshBox(position: ArrayLike<number>): MassProps['bbox'] {
  const b: MassProps['bbox'] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i += 3) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], position[i + k]); b[k + 3] = Math.max(b[k + 3], position[i + k]); }
  return b;
}

/** kg from mm³ and kg/m³. */
export const massOf = (volumeMm3: number, density: number): number => volumeMm3 * 1e-9 * density;

export interface BodyMass extends MassProps { id: string; name: string; material: string }
/** Volume from the B-rep (exact) when the body carries it, else from the mesh; CoG from the mesh. */
export function bodyMass(b: { id: string; name: string; position: ArrayLike<number>; index: ArrayLike<number>; volume?: number }, materialId: string | undefined): BodyMass {
  const m = materialById(materialId), mv = meshVolume(b.position, b.index), centroid = mv.centroid;
  const volume = b.volume && b.volume > 0 ? b.volume : mv.volume;
  return { id: b.id, name: b.name, material: m.id, volume, mass: massOf(volume, m.density), cog: centroid, bbox: meshBox(b.position) };
}

/** Combined properties: mass-weighted centre of gravity, union box. */
export function totalMass(parts: MassProps[]): MassProps {
  const mass = parts.reduce((s, p) => s + p.mass, 0), volume = parts.reduce((s, p) => s + p.volume, 0);
  const cog: [number, number, number] = [0, 1, 2].map((k) => (mass ? parts.reduce((s, p) => s + p.mass * p.cog[k], 0) / mass : 0)) as never;
  const bbox: MassProps['bbox'] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const p of parts) for (let k = 0; k < 3; k++) { bbox[k] = Math.min(bbox[k], p.bbox[k]); bbox[k + 3] = Math.max(bbox[k + 3], p.bbox[k + 3]); }
  return { volume, mass, cog, bbox };
}

export const fmtMass = (kg: number): string => (kg < 1 ? `${(kg * 1000).toFixed(1)} g` : `${kg.toFixed(kg < 10 ? 3 : 2)} kg`);
