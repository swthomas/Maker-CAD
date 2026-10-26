/** Interference between posed instances: exact mesh booleans (manifold-3d) on the kernel meshes. */
import type * as THREE from 'three';
import type { ManifoldToplevel, Manifold } from 'manifold-3d';
import { solveAssembly } from './solve';
import type { Assembly, Joint } from './types';

export interface BodyGeom { id: string; position: Float32Array; index: Uint32Array }
export interface Clash { a: string; b: string; volume: number }
export interface SweepStep { value: number; clashes: Clash[] }
/** Below this overlap (mm³) two parts count as touching, not clashing (mesh tolerance). */
export const CLASH_TOL = 1;

/** Kernel meshes repeat vertices per face; weld them so manifold sees a closed solid. */
export function weld(position: Float32Array, index: Uint32Array, eps = 1e-4): { vert: Float32Array; tri: Uint32Array } {
  const map = new Map<string, number>(), verts: number[] = [], remap = new Uint32Array(position.length / 3);
  for (let i = 0; i < position.length / 3; i++) {
    const k = `${Math.round(position[i * 3] / eps)},${Math.round(position[i * 3 + 1] / eps)},${Math.round(position[i * 3 + 2] / eps)}`;
    let v = map.get(k);
    if (v === undefined) { v = verts.length / 3; map.set(k, v); verts.push(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]); }
    remap[i] = v;
  }
  const tri: number[] = [];
  for (let t = 0; t < index.length; t += 3) { const a = remap[index[t]], b = remap[index[t + 1]], c = remap[index[t + 2]]; if (a !== b && b !== c && a !== c) tri.push(a, b, c); }
  return { vert: new Float32Array(verts), tri: new Uint32Array(tri) };
}

export class InterferenceChecker {
  private M: ManifoldToplevel;
  private cache = new Map<string, Manifold | null>();
  constructor(M: ManifoldToplevel) { this.M = M; }
  /** Manifold of a body (cached until `reset`); null if the mesh isn't a closed solid. */
  solid(b: BodyGeom): Manifold | null {
    if (this.cache.has(b.id)) return this.cache.get(b.id)!;
    let m: Manifold | null = null;
    try {
      const w = weld(b.position, b.index);
      const mesh = new this.M.Mesh({ numProp: 3, vertProperties: w.vert, triVerts: w.tri });
      mesh.merge();
      m = new this.M.Manifold(mesh);
      if (m.isEmpty()) m = null;
    } catch { m = null; }
    this.cache.set(b.id, m);
    return m;
  }
  reset(): void { for (const m of this.cache.values()) m?.delete(); this.cache.clear(); }

  /** Overlap volume of every pair of instances at the given poses. */
  clashes(a: Assembly, bodies: BodyGeom[], poses: Map<string, THREE.Matrix4>): Clash[] {
    const posed: { id: string; m: Manifold; box: number[] }[] = [];
    for (const inst of a.instances) {
      const comp = a.components.find((c) => c.id === inst.component);
      const b = comp && bodies.find((x) => x.id === comp.body);
      const s = b && this.solid(b);
      const p = poses.get(inst.id);
      if (!s || !p) continue;
      const m = s.transform(Array.from(p.elements) as never);
      const bb = m.boundingBox();
      posed.push({ id: inst.id, m, box: [...bb.min, ...bb.max] });
    }
    const out: Clash[] = [];
    for (let i = 0; i < posed.length; i++) for (let j = i + 1; j < posed.length; j++) {
      const A = posed[i], B = posed[j];
      if (A.box[3] < B.box[0] || B.box[3] < A.box[0] || A.box[4] < B.box[1] || B.box[4] < A.box[1] || A.box[5] < B.box[2] || B.box[5] < A.box[2]) continue;
      const x = A.m.intersect(B.m);
      const v = x.volume();
      x.delete();
      if (v > CLASH_TOL) out.push({ a: A.id, b: B.id, volume: v });
    }
    for (const p of posed) p.m.delete();
    return out;
  }

  /** Interference between every pair of timeline bodies as they are modelled (no poses), with the overlap solid of
   * each clash (kernel frame) so the view can show where it is. */
  bodyClashes(bodies: (BodyGeom & { bbox?: number[] })[]): (Clash & { position: Float32Array; index: Uint32Array; bbox: number[] })[] {
    const out: (Clash & { position: Float32Array; index: Uint32Array; bbox: number[] })[] = [];
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
      const A = bodies[i], B = bodies[j];
      if (A.bbox && B.bbox && (A.bbox[3] < B.bbox[0] || B.bbox[3] < A.bbox[0] || A.bbox[4] < B.bbox[1] || B.bbox[4] < A.bbox[1] || A.bbox[5] < B.bbox[2] || B.bbox[5] < A.bbox[2])) continue;
      const a = this.solid(A), b = this.solid(B);
      if (!a || !b) continue;
      const x = a.intersect(b), v = x.volume();
      if (v > CLASH_TOL) {
        const m = x.getMesh(), bb = x.boundingBox();
        const position = new Float32Array(m.vertProperties.length / m.numProp * 3);
        for (let s = 0, d = 0; s < m.vertProperties.length; s += m.numProp, d += 3) { position[d] = m.vertProperties[s]; position[d + 1] = m.vertProperties[s + 1]; position[d + 2] = m.vertProperties[s + 2]; }
        out.push({ a: A.id, b: B.id, volume: v, position, index: new Uint32Array(m.triVerts), bbox: [...bb.min, ...bb.max] });
      }
      x.delete();
    }
    return out;
  }

  /** Drive one joint across its range (limits, else ±180° / 0…100 mm) and record the clashes at each step. */
  sweep(a: Assembly, bodies: BodyGeom[], joint: Joint, steps = 24): SweepStep[] {
    const lo = joint.min ?? (joint.type === 'revolute' ? -180 : 0), hi = joint.max ?? (joint.type === 'revolute' ? 180 : 100);
    const out: SweepStep[] = [];
    for (let k = 0; k <= steps; k++) {
      const value = lo + ((hi - lo) * k) / steps;
      const { poses } = solveAssembly(a, { [joint.id]: value });
      out.push({ value, clashes: this.clashes(a, bodies, poses) });
    }
    return out;
  }
}

/** "Clear from −30° to 45°; clashes 50°…90° (Arm 1 ↔ Base 1, up to 12.3 cm³)". */
export function sweepSummary(steps: SweepStep[], j: Joint, names: (id: string) => string): string {
  const unit = j.type === 'revolute' ? '°' : ' mm';
  const bad = steps.filter((s) => s.clashes.length);
  if (!bad.length) return `${j.name}: no interference from ${+steps[0].value.toFixed(2)}${unit} to ${+steps.at(-1)!.value.toFixed(2)}${unit} (${steps.length} positions).`;
  const worst = bad.flatMap((s) => s.clashes).reduce((m, c) => (c.volume > m.volume ? c : m));
  const pairs = [...new Set(bad.flatMap((s) => s.clashes.map((c) => `${names(c.a)} ↔ ${names(c.b)}`)))].join(', ');
  return `${j.name}: interference at ${bad.length}/${steps.length} positions, ${+bad[0].value.toFixed(2)}${unit}…${+bad.at(-1)!.value.toFixed(2)}${unit} (${pairs}; worst ${(worst.volume / 1000).toFixed(2)} cm³).`;
}
