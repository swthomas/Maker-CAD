/**
 * Thin wrapper around manifold-3d (WASM, Apache-2.0): robust 2D/3D booleans that always return
 * watertight, edge-manifold meshes. The WASM module is loaded once — in the browser by
 * src/manifoldLoader.ts, in node by `await initCSGNode()` (src/csgNode.ts) — and then everything here is synchronous.
 */
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';

export type Pt = { x: number; y: number };
/** Indexed triangle mesh, mm. Triangles are CCW seen from outside. */
export interface IndexedMesh { positions: Float32Array; indices: Uint32Array }

let wasm: ManifoldToplevel | null = null;
const listeners: (() => void)[] = [];

export function setCSG(mod: ManifoldToplevel): void {
  if (wasm) return;
  mod.setup();
  wasm = mod;
  for (const fn of listeners.splice(0)) fn();
}
export function csgReady(): boolean {
  return wasm !== null;
}
export function onCSGReady(fn: () => void): void {
  if (wasm) fn();
  else listeners.push(fn);
}
export function csg(): ManifoldToplevel {
  if (!wasm) throw new Error('CSG engine (manifold-3d) not loaded yet');
  return wasm;
}
/** Signed area (CCW > 0). */
export function signedArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x * pts[i].y - pts[i].x * pts[j].y);
  return a / 2;
}
export const ccw = (pts: Pt[]): Pt[] => (signedArea(pts) < 0 ? [...pts].reverse() : pts);
export const toVec2 = (pts: Pt[]): [number, number][] => pts.map((p) => [p.x, p.y]);
export const fromVec2 = (poly: readonly (readonly number[])[]): Pt[] => poly.map((v) => ({ x: v[0], y: v[1] }));

export function circlePts(cx: number, cy: number, r: number, segments: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}

/** Run fn with a scope that deletes every WASM object registered via `keep` when it returns. */
export function scoped<T>(fn: (keep: <O extends { delete(): void }>(o: O) => O) => T): T {
  const owned: { delete(): void }[] = [];
  try {
    return fn((o) => { owned.push(o); return o; });
  } finally {
    for (const o of owned) o.delete();
  }
}

export function section(loops: Pt[][]): CrossSection {
  return new (csg().CrossSection)(loops.map((l) => toVec2(ccw(l))), 'Positive');
}

/** One connected region: outer loop CCW, holes CW. */
export interface Region { outer: Pt[]; holes: Pt[][] }

/** Decompose a cross-section into connected regions with their holes. */
export function regionsOf(cs: CrossSection): Region[] {
  const out: Region[] = [];
  for (const part of cs.decompose()) {
    const loops = part.toPolygons().map(fromVec2);
    part.delete();
    let oi = 0, best = -Infinity;
    loops.forEach((l, i) => { const a = signedArea(l); if (a > best) { best = a; oi = i; } });
    if (!loops.length) continue;
    out.push({ outer: ccw(loops[oi]), holes: loops.filter((_, i) => i !== oi).map((l) => (signedArea(l) > 0 ? [...l].reverse() : l)) });
  }
  return out;
}

export function meshOf(m: Manifold): IndexedMesh {
  const mesh = m.getMesh();
  const np = mesh.numProp;
  const nv = mesh.vertProperties.length / np;
  const positions = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) positions[i * 3 + k] = mesh.vertProperties[i * np + k];
  return { positions, indices: new Uint32Array(mesh.triVerts) };
}

/** Extrude a set of regions (outer + holes) from z0 by height h. */
export function extrudeRegions(regions: Region[], h: number, z0 = 0): IndexedMesh {
  return scoped((keep) => {
    const loops = regions.flatMap((r) => [r.outer, ...r.holes.map((hl) => (signedArea(hl) > 0 ? [...hl].reverse() : hl))]);
    const cs = keep(new (csg().CrossSection)(loops.map(toVec2), 'Positive'));
    const m = keep(csg().Manifold.extrude(cs, h));
    const t = keep(m.translate([0, 0, z0]));
    return meshOf(t);
  });
}

/** Flatten an indexed mesh to a triangle soup (9 floats per triangle). */
export function soup(mesh: IndexedMesh, map?: (x: number, y: number, z: number) => [number, number, number]): Float32Array {
  const out = new Float32Array(mesh.indices.length * 3);
  for (let i = 0; i < mesh.indices.length; i++) {
    const v = mesh.indices[i] * 3;
    const p = map ? map(mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2]) : [mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2]];
    out[i * 3] = p[0]; out[i * 3 + 1] = p[1]; out[i * 3 + 2] = p[2];
  }
  return out;
}

export function meshBBox(mesh: IndexedMesh): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], mesh.positions[i + k]); max[k] = Math.max(max[k], mesh.positions[i + k]); }
  return { min, max };
}

/** Edge-manifold check: every undirected edge is used by exactly two triangles, once in each direction. */
export function edgeManifold(mesh: IndexedMesh): { ok: boolean; boundary: number; nonManifold: number; edges: number } {
  const dir = new Map<string, number>();
  const I = mesh.indices;
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = I[t + k], b = I[t + ((k + 1) % 3)];
    const key = `${a},${b}`;
    dir.set(key, (dir.get(key) ?? 0) + 1);
  }
  let boundary = 0, nonManifold = 0, edges = 0;
  for (const [key, n] of dir) {
    const [a, b] = key.split(',');
    const back = dir.get(`${b},${a}`) ?? 0;
    if (n !== 1 || back !== 1) { if (n > 1 || back > 1) nonManifold++; else boundary++; }
    if (a < b || !dir.has(`${b},${a}`)) edges++;
  }
  return { ok: boundary === 0 && nonManifold === 0, boundary, nonManifold, edges };
}

/** Weld a triangle soup into an indexed mesh (exact float match after rounding to 1e-4 mm). */
export function weld(tris: Float32Array): IndexedMesh {
  const map = new Map<string, number>();
  const pos: number[] = [];
  const idx = new Uint32Array(tris.length / 3);
  for (let i = 0; i < tris.length / 3; i++) {
    const x = tris[i * 3], y = tris[i * 3 + 1], z = tris[i * 3 + 2];
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let id = map.get(key);
    if (id === undefined) { id = pos.length / 3; map.set(key, id); pos.push(x, y, z); }
    idx[i] = id;
  }
  return { positions: new Float32Array(pos), indices: idx };
}

export function meshVolume(mesh: IndexedMesh): number {
  let v = 0;
  const P = mesh.positions, I = mesh.indices;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  return v / 6;
}
