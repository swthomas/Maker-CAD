/**
 * Minimal glTF 2.0 binary (.glb) writer for the photoreal export: one node + mesh per item, PBR materials from the
 * appearance library (the full appearance record rides in material.extras.maker so Blender can build its procedural
 * node tree), optional node animation (turntable is done by the camera; this is for e.g. the recliner reclining).
 * Units: metres (glTF), Y up — mm in, ×0.001 out. Pure (no DOM): node tests parse the result back.
 */
import * as THREE from 'three';
import { appearanceById, srgbToLinear } from './materials';
import type { PreparedItem } from './renderScene';

export interface GLBAnimation {
  name: string;
  fps: number;
  /** per frame: item id → world matrix of the item's ORIGINAL local frame (same convention as RenderItem.matrix) */
  frames: Map<string, THREE.Matrix4>[];
}
export interface GLBOptions { animation?: GLBAnimation; scene?: string; extras?: Record<string, unknown> }

const MM = 0.001;
const align4 = (n: number) => (n + 3) & ~3;

class BinBuilder {
  chunks: Uint8Array[] = []; length = 0;
  views: { buffer: 0; byteOffset: number; byteLength: number; target?: number }[] = [];
  accessors: Record<string, unknown>[] = [];
  add(data: Float32Array | Uint32Array, type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4', target?: number, minmax = false): number {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const off = this.length;
    this.chunks.push(bytes.slice()); this.length += bytes.byteLength;
    const pad = align4(this.length) - this.length;
    if (pad) { this.chunks.push(new Uint8Array(pad)); this.length += pad; }
    this.views.push({ buffer: 0, byteOffset: off, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type];
    const acc: Record<string, unknown> = { bufferView: this.views.length - 1, componentType: data instanceof Float32Array ? 5126 : 5125, count: data.length / comps, type };
    if (minmax) {
      const mn = new Array(comps).fill(Infinity), mx = new Array(comps).fill(-Infinity);
      for (let i = 0; i < data.length; i++) { const k = i % comps; if (data[i] < mn[k]) mn[k] = data[i]; if (data[i] > mx[k]) mx[k] = data[i]; }
      acc.min = mn; acc.max = mx;
    }
    this.accessors.push(acc);
    return this.accessors.length - 1;
  }
  bytes(): Uint8Array { const out = new Uint8Array(this.length); let o = 0; for (const c of this.chunks) { out.set(c, o); o += c.byteLength; } return out; }
}

function trs(m: THREE.Matrix4): { t: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 } {
  const t = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.decompose(t, q, s);
  return { t: t.multiplyScalar(MM), q, s };
}

/** glTF material for an appearance id (metallic-roughness + KHR extensions three.js and Blender both read). */
export function gltfMaterial(id: string): Record<string, unknown> {
  const a = appearanceById(id);
  const [r, g, b] = srgbToLinear(a.color);
  const ext: Record<string, unknown> = {};
  if (a.clearcoat) ext.KHR_materials_clearcoat = { clearcoatFactor: a.clearcoat, clearcoatRoughnessFactor: a.clearcoatRoughness ?? 0.3 };
  if (a.sheen) ext.KHR_materials_sheen = { sheenColorFactor: srgbToLinear(a.color2 ?? a.color), sheenRoughnessFactor: 0.6 };
  if (a.anisotropy) ext.KHR_materials_anisotropy = { anisotropyStrength: a.anisotropy, anisotropyRotation: 0 };
  return {
    name: a.id,
    pbrMetallicRoughness: { baseColorFactor: [r, g, b, 1], metallicFactor: a.metallic, roughnessFactor: a.roughness },
    ...(Object.keys(ext).length ? { extensions: ext } : {}),
    extras: { maker: a },
  };
}

export function writeGLB(items: PreparedItem[], opts: GLBOptions = {}): Uint8Array {
  const bin = new BinBuilder();
  const matIds = [...new Set(items.map((i) => i.appearance))];
  const materials = matIds.map(gltfMaterial);
  const used = new Set<string>();
  for (const m of materials) for (const k of Object.keys((m.extensions as object) ?? {})) used.add(k);
  const meshes: unknown[] = [], nodes: Record<string, unknown>[] = [];
  items.forEach((it) => {
    const pos = it.geometry.getAttribute('position'), nor = it.geometry.getAttribute('normal'), uv = it.geometry.getAttribute('uv');
    const p = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count * 3; i++) p[i] = (pos.array as ArrayLike<number>)[i] * MM;
    const n = new Float32Array(nor.array as ArrayLike<number>);
    for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
    const attributes: Record<string, number> = { POSITION: bin.add(p, 'VEC3', 34962, true), NORMAL: bin.add(n, 'VEC3', 34962) };
    if (uv) attributes.TEXCOORD_0 = bin.add(new Float32Array(uv.array as ArrayLike<number>), 'VEC2', 34962);
    meshes.push({ name: it.id, primitives: [{ attributes, material: matIds.indexOf(it.appearance), mode: 4 }] });
    const { t, q, s } = trs(it.matrix);
    nodes.push({ name: it.id, mesh: meshes.length - 1, translation: t.toArray(), rotation: q.toArray(), ...(Math.abs(s.x - 1) + Math.abs(s.y - 1) + Math.abs(s.z - 1) > 1e-6 ? { scale: s.toArray() } : {}),
      extras: { maker: { id: it.id, appearance: it.appearance, group: it.group ?? it.id, extentMm: it.extent } } });
  });
  const gltf: Record<string, unknown> = {
    asset: { version: '2.0', generator: 'Maker CAD photoreal export' },
    scene: 0,
    scenes: [{ name: opts.scene ?? 'Maker CAD', nodes: nodes.map((_, i) => i), ...(opts.extras ? { extras: opts.extras } : {}) }],
    nodes, meshes, materials,
  };
  if (used.size) gltf.extensionsUsed = [...used];
  const anim = opts.animation;
  if (anim && anim.frames.length > 1) {
    const times = new Float32Array(anim.frames.length).map((_, i) => i / anim.fps);
    const tAcc = bin.add(times, 'SCALAR', undefined, true);
    const samplers: unknown[] = [], channels: unknown[] = [];
    items.forEach((it, ni) => {
      const Rinv = it.grain.clone().invert();
      const T = new Float32Array(anim.frames.length * 3), Q = new Float32Array(anim.frames.length * 4);
      let prev: THREE.Quaternion | null = null, moves = false, t0: THREE.Vector3 | null = null, q0: THREE.Quaternion | null = null;
      anim.frames.forEach((f, k) => {
        const m = (f.get(it.id) ?? it.matrix.clone().multiply(it.grain)).clone().multiply(Rinv);
        const { t, q } = trs(m);
        if (prev && prev.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        prev = q;
        T.set(t.toArray(), k * 3); Q.set(q.toArray(), k * 4);
        if (!t0 || !q0) { t0 = t.clone(); q0 = q.clone(); } else if (t.distanceTo(t0) > 1e-6 || 1 - Math.abs(q.dot(q0)) > 1e-9) moves = true; // 1 µm / ~0.005°
      });
      if (!moves) return;
      samplers.push({ input: tAcc, output: bin.add(T, 'VEC3'), interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node: ni, path: 'translation' } });
      samplers.push({ input: tAcc, output: bin.add(Q, 'VEC4'), interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node: ni, path: 'rotation' } });
    });
    if (channels.length) gltf.animations = [{ name: anim.name, samplers, channels }];
  }
  const body = bin.bytes();
  gltf.buffers = [{ byteLength: body.byteLength }];
  gltf.bufferViews = bin.views;
  gltf.accessors = bin.accessors;
  let json = new TextEncoder().encode(JSON.stringify(gltf));
  const jl = align4(json.byteLength);
  if (jl !== json.byteLength) { const j = new Uint8Array(jl).fill(0x20); j.set(json); json = j; }
  const total = 12 + 8 + jl + 8 + body.byteLength;
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); out.set(json, 20);
  dv.setUint32(20 + jl, body.byteLength, true); dv.setUint32(24 + jl, 0x004e4942, true); out.set(body, 28 + jl);
  return out;
}

/** Parse a .glb back (tests, and the job runner's sanity check): JSON + binary chunk. */
export function readGLB(bytes: Uint8Array): { json: Record<string, any>; bin: Uint8Array } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a glTF binary');
  if (dv.getUint32(8, true) !== bytes.byteLength) throw new Error('glb length mismatch');
  const jl = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jl)));
  const bl = dv.getUint32(20 + jl, true);
  return { json, bin: bytes.subarray(28 + jl, 28 + jl + bl) };
}
/** Float data of an accessor (tests). */
export function accessorData(g: { json: Record<string, any>; bin: Uint8Array }, i: number): Float32Array {
  const a = g.json.accessors[i], v = g.json.bufferViews[a.bufferView];
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type as 'SCALAR'];
  return new Float32Array(g.bin.slice(v.byteOffset, v.byteOffset + a.count * comps * 4).buffer);
}
