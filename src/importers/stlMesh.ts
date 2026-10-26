/** STL import (Phase 7): binary or ASCII STL → a mesh body (display, measure, section, mass; not a B-rep).
 * Stored in the document as base64 float32 triangles (mm, Z up), so it saves with the project and undoes. */
import type { BodyMesh } from '../kernel/mesh';

export interface MeshBody { id: string; name: string; /** base64 of Float32Array, 9 floats per triangle, mm, Z up */ data: string; tris: number; source: string; units: 'mm' | 'in' }
export const MAX_STL_TRIS = 400_000;

/** Parse binary or ASCII STL into triangle positions (9 floats per triangle, file units). */
export function parseSTL(bytes: Uint8Array): Float32Array {
  if (bytes.length >= 84) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = dv.getUint32(80, true);
    if (84 + 50 * n === bytes.length) {
      const out = new Float32Array(n * 9);
      for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) out[t * 9 + k] = dv.getFloat32(84 + t * 50 + 12 + k * 4, true);
      return out;
    }
  }
  const text = new TextDecoder().decode(bytes);
  if (!/^\s*solid/i.test(text) || !/facet/i.test(text)) throw new Error('This is not an STL file (neither binary STL nor ASCII “solid … facet … vertex”).');
  const v: number[] = [];
  const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi;
  for (let m = re.exec(text); m; m = re.exec(text)) v.push(+m[1], +m[2], +m[3]);
  if (v.length % 9 || v.some((x) => !Number.isFinite(x))) throw new Error('The ASCII STL has a broken facet (each facet needs three numeric vertices).');
  return Float32Array.from(v);
}

export function toB64(f: Float32Array): string {
  const u = new Uint8Array(f.buffer, f.byteOffset, f.byteLength);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(s: string): Float32Array {
  const b = atob(s), u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return new Float32Array(u.buffer);
}

/** Make a mesh body from STL bytes: scaled to mm, refused when empty or too large, with a plain message. */
export function meshBodyFromSTL(bytes: Uint8Array, name: string, units: 'mm' | 'in', id = `mesh_${Math.random().toString(36).slice(2, 8)}`): MeshBody {
  const t = parseSTL(bytes), n = t.length / 9;
  if (!n) throw new Error('The STL has no triangles.');
  if (n > MAX_STL_TRIS) throw new Error(`The STL has ${n.toLocaleString()} triangles — the limit is ${MAX_STL_TRIS.toLocaleString()}. Decimate it first (e.g. in your slicer or MeshLab).`);
  if (units === 'in') for (let i = 0; i < t.length; i++) t[i] *= 25.4;
  return { id, name, data: toB64(t), tris: n, source: name, units };
}

const cache = new Map<string, BodyMesh>();
/** Display / inspect body: flat-shaded triangles, feature edges (crease > 25° or open boundary), exact signed volume. */
export function meshBodyMesh(m: MeshBody): BodyMesh {
  const key = `${m.id}|${m.data.length}|${m.data.slice(0, 64)}|${m.name}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const t = fromB64(m.data), n = t.length / 9;
  const position = new Float32Array(t), normal = new Float32Array(t.length), index = new Uint32Array(n * 3);
  const bbox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  let vol = 0;
  const fn: number[][] = [];
  for (let i = 0; i < n; i++) {
    const o = i * 9, ax = t[o], ay = t[o + 1], az = t[o + 2], ux = t[o + 3] - ax, uy = t[o + 4] - ay, uz = t[o + 5] - az, vx = t[o + 6] - ax, vy = t[o + 7] - ay, vz = t[o + 8] - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    fn.push([nx, ny, nz]);
    for (let k = 0; k < 3; k++) { normal[o + k * 3] = nx; normal[o + k * 3 + 1] = ny; normal[o + k * 3 + 2] = nz; index[i * 3 + k] = i * 3 + k; }
    for (let k = 0; k < 9; k++) { const j = k % 3; bbox[j] = Math.min(bbox[j], t[o + k]); bbox[j + 3] = Math.max(bbox[j + 3], t[o + k]); }
    vol += (ax * (t[o + 4] * t[o + 8] - t[o + 5] * t[o + 7]) - ay * (t[o + 3] * t[o + 8] - t[o + 5] * t[o + 6]) + az * (t[o + 3] * t[o + 7] - t[o + 4] * t[o + 6])) / 6;
  }
  // feature edges: weld vertices, then keep edges whose faces meet at > 25° (or that have one face)
  const vk = (o: number) => `${Math.round(t[o] * 1e4)},${Math.round(t[o + 1] * 1e4)},${Math.round(t[o + 2] * 1e4)}`;
  const edges = new Map<string, { a: number; b: number; f: number[] }>();
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    const a = i * 9 + k * 3, b = i * 9 + ((k + 1) % 3) * 3, ka = vk(a), kb = vk(b), key2 = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    const e = edges.get(key2); if (e) e.f.push(i); else edges.set(key2, { a, b, f: [i] });
  }
  const cos = Math.cos((25 * Math.PI) / 180), ev: number[] = [];
  for (const e of edges.values()) {
    const crease = e.f.length !== 2 || fn[e.f[0]][0] * fn[e.f[1]][0] + fn[e.f[0]][1] * fn[e.f[1]][1] + fn[e.f[0]][2] * fn[e.f[1]][2] < cos;
    if (crease) ev.push(t[e.a], t[e.a + 1], t[e.a + 2], t[e.b], t[e.b + 1], t[e.b + 2]);
  }
  const body: BodyMesh = { id: m.id, name: m.name, feature: 'stl-import', position, normal, index, edges: new Float32Array(ev), volume: Math.abs(vol), bbox, faces: 0 };
  cache.set(key, body);
  return body;
}
/** Open edges (each used by one triangle): 0 for a closed (watertight) mesh. */
export function openEdges(m: MeshBody): number {
  const t = fromB64(m.data), n = t.length / 9, count = new Map<string, number>();
  const vk = (o: number) => `${Math.round(t[o] * 1e4)},${Math.round(t[o + 1] * 1e4)},${Math.round(t[o + 2] * 1e4)}`;
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const a = vk(i * 9 + k * 3), b = vk(i * 9 + ((k + 1) % 3) * 3), key = a < b ? `${a}|${b}` : `${b}|${a}`; count.set(key, (count.get(key) ?? 0) + 1); }
  let open = 0; for (const c of count.values()) if (c === 1) open++;
  return open;
}

/** A copy of the mesh body moved by d (mm); the triangles are re-encoded so saves keep the placement. */
export function translateMeshBody(m: MeshBody, d: [number, number, number]): MeshBody {
  if (!d.some((v) => v !== 0)) return m;
  const f = fromB64(m.data).slice();
  for (let i = 0; i < f.length; i += 3) { f[i] += d[0]; f[i + 1] += d[1]; f[i + 2] += d[2]; }
  return { ...m, data: toB64(f) };
}
