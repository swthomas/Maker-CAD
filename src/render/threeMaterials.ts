/**
 * Real-time (three.js) versions of the appearance library: MeshPhysicalMaterials with procedural DataTextures
 * (no canvas, so node tests run them). Same colours / roughness / clearcoat / sheen / anisotropy numbers as the
 * Blender materials; wood grain runs along u, which grainUV() lays along each part's long axis.
 * Texture space: u, v in metres (see renderScene.boxUV); `repeat` turns that into tiles of TILE_M metres.
 */
import * as THREE from 'three';
import { appearanceById, srgbToLinear, type Appearance } from './materials';
import { grainFrame } from './renderScene';
import { END_GRAIN_ASPECT } from './liteAO';
import { markPhase } from '../mainThread';

import { fbm, TEX, textureSet, TILE_M, veinStrength, type TexSet } from './texGen';
export { fbm, TEX, textureSet, TILE_M, veinStrength, type TexSet };

const cache = new Map<string, THREE.MeshPhysicalMaterial>();
// ——— textures off the main thread (browser): a look starts with a 4 × 4 placeholder of its base colour / roughness and
// its maps get the real data when a worker is done (same texture objects, so clones and programs are unaffected).
// Two passes per look: a quarter-resolution QUICK pass (tens of ms) for every look first, then the full-resolution
// pass; a small pool of workers (≤ 3) shares the queue, quick jobs always ahead of full ones ———
type TexJob = { a: Appearance; w: number; h: number; full: boolean; done: (t: TexSet) => void };
type PoolWorker = { wk: Worker; busy: number };
/** undefined: not started yet; null: no workers (node, texworker=0, or they failed) */
let pool: PoolWorker[] | null | undefined;
const jobs = new Map<number, TexJob>(); let jobSeq = 0;
const quickQ: number[] = [], fullQ: number[] = [];
const readyFns = new Set<() => void>();
/** called whenever a look's real textures arrive (the view asks for a frame) */
export function onTexturesReady(fn: () => void): () => void { readyFns.add(fn); return () => readyFns.delete(fn); }
/** looks still waiting for their full-resolution textures */
export const texturesPending = (): number => [...jobs.values()].filter((j) => j.full).length;
const texStat = { mode: '' as '' | 'worker' | 'main thread', workers: 0, quick: 0, ready: 0, first: 0, last: 0, fallback: '' };
/** for the ?debug=view overlay: where textures are built and how many have arrived (first = first quick pass in, ms
 * after its look was created; last = latest full-resolution set) */
export function textureStatus(): string {
  if (!texStat.mode) return 'textures: none yet';
  const pend = texturesPending();
  return `textures: ${texStat.mode}${texStat.mode === 'worker' && texStat.workers > 1 ? ` ×${texStat.workers}` : ''}${texStat.fallback ? ` (${texStat.fallback})` : ''} · ${texStat.ready} ready${pend ? ` · ${pend} building` : ''}${texStat.quick ? ` · quick ${texStat.quick}${texStat.first ? ` (first ${texStat.first.toFixed(0)} ms)` : ''}` : ''}${texStat.last ? ` · last ${texStat.last.toFixed(0)} ms` : ''}`;
}
/** a worker pool that hasn't answered in this long is given up on: its looks are built here */
const WORKER_TIMEOUT_MS = 10000;
/** quick pass: 1/QUICK_DIV of the full size per side (≥ 16 px) */
export const QUICK_DIV = 4;
let lastWorkerSign = 0, watchdog: ReturnType<typeof setTimeout> | null = null;
/** while jobs are queued, the workers must deliver something every WORKER_TIMEOUT_MS (a long queue is fine) */
function armWatchdog(): void {
  if (watchdog || !pool) return;
  const armed = performance.now();
  watchdog = setTimeout(() => {
    watchdog = null;
    if (!jobs.size || !pool) return;
    // fired late: the MAIN thread was blocked (a long build / shader compile), and the workers' replies may be queued
    // behind this timer — not silence. Look again after the queued messages have run (seen on the lounge's first load:
    // a 7.9 s load task made every texture fall back to the main thread)
    const late = performance.now() - armed > WORKER_TIMEOUT_MS * 1.3;
    if (late) { lastWorkerSign = Math.max(lastWorkerSign, performance.now() - WORKER_TIMEOUT_MS / 2); armWatchdog(); return; }
    if (performance.now() - lastWorkerSign > WORKER_TIMEOUT_MS) fallbackAll(`worker silent for ${WORKER_TIMEOUT_MS / 1000} s`); else armWatchdog();
  }, WORKER_TIMEOUT_MS);
  (watchdog as { unref?: () => void }).unref?.(); // node tests: don't keep the process alive
}
function fallbackAll(why: string): void {
  pool = null; texStat.mode = 'main thread'; texStat.fallback = why;
  quickQ.length = 0; fullQ.length = 0;
  // quick passes are dropped: each look is built once, at full size
  for (const [id, j] of [...jobs]) { jobs.delete(id); if (j.full) j.done(textureSet(j.a, j.w, j.h)); }
}
/** Put generated data into a look's existing texture objects (clones share them). The placeholder's GL storage is
 * immutable (texStorage2D at 4 × 4), so the texture is disposed FIRST — with its old source still attached, so the
 * renderer finds and frees that storage — and the next draw allocates the real size. Swapping the source without the
 * dispose kept the 4 × 4 storage: the upload failed and every look stayed its flat base colour. */
export function swapTextureData(tex: THREE.Texture, data: Uint8Array, w: number, h: number): void {
  tex.dispose();
  tex.source = new THREE.TextureSource({ data, width: w, height: h });
  tex.needsUpdate = true;
}
/** hand queued jobs to idle workers, every quick job before any full one */
function dispatch(): void {
  if (!pool) return;
  for (const p of pool) {
    if (p.busy) continue;
    const id = quickQ.shift() ?? fullQ.shift();
    if (id === undefined) return;
    const j = jobs.get(id); if (!j) continue;
    p.busy = id; p.wk.postMessage({ id, a: j.a, w: j.w, h: j.h });
  }
}
function poolSize(): number {
  const hc = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 2;
  const m = typeof location !== 'undefined' ? /[?&]texworkers=(\d+)/.exec(location.search) : null;
  return Math.max(1, Math.min(3, m ? +m[1] : hc - 1));
}
function texWorkers(): PoolWorker[] | null {
  if (pool !== undefined) return pool;
  pool = null;
  try {
    if (typeof Worker !== 'undefined' && typeof location !== 'undefined' && !/[?&]texworker=0\b/.test(location.search)) {
      const made: PoolWorker[] = [];
      for (let n = poolSize(), i = 0; i < n; i++) {
        const wk = new Worker(new URL('./texWorker.ts', import.meta.url), { type: 'module' });
        const p: PoolWorker = { wk, busy: 0 };
        wk.onmessage = (e: MessageEvent<TexSet & { id: number }>) => {
          lastWorkerSign = performance.now(); p.busy = 0;
          const t = performance.now(), j = jobs.get(e.data.id); jobs.delete(e.data.id); j?.done(e.data);
          markPhase(`textures: ${j?.full ? 'full' : 'quick'} swap`, t);
          dispatch();
        };
        // a worker that can't start (CSP, old browser, a module-worker import error): finish what's queued here, and build
        // later looks synchronously
        wk.onerror = (e) => { e.preventDefault?.(); console.warn('[maker-cad] texture worker failed; building textures on the main thread', e.message ?? e); fallbackAll('worker failed'); };
        wk.onmessageerror = () => fallbackAll('worker message error');
        made.push(p);
      }
      pool = made; texStat.mode = 'worker'; texStat.workers = made.length;
    }
  } catch { pool = null; }
  if (!pool) texStat.mode = 'main thread';
  return pool;
}
function placeholderSet(a: Appearance): TexSet {
  const n = 4 * 4 * 4, color = new Uint8Array(n), rough = new Uint8Array(n), bump = new Uint8Array(n).fill(128);
  const c = [1, 3, 5].map((i) => parseInt(a.color.slice(i, i + 2), 16)), r = Math.round(Math.max(0, Math.min(1, a.roughness)) * 255);
  for (let k = 0; k < n; k += 4) { color.set([c[0], c[1], c[2], 255], k); rough.set([r, r, r, 255], k); bump[k + 3] = 255; }
  return { color, rough, bump, w: 4, h: 4 };
}
function dataTex(px: Uint8Array, w: number, h: number, srgbSpace: boolean, rep: [number, number], aniso = 8): THREE.DataTexture {
  const t = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
  t.colorSpace = srgbSpace ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / rep[0], 1 / rep[1]);
  t.channel = 1; // the grain UV set (attribute "uv1"), see grainUV()
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}
/** Shared physical material for an appearance (cached; don't dispose). */
export function physicalMaterial(id: string): THREE.MeshPhysicalMaterial {
  const hit = cache.get(id); if (hit) return hit;
  const a = appearanceById(id);
  const tile = a.tileM ?? TILE_M[a.kind] ?? [0.2, 0.2];
  // square tiles (leather, fabric, stone, marble) get square textures so the grain isn't stretched; 256² keeps a build ≈ 0.2 s
  // marble and fabric get 512² (thin veins on a 1.6 m tile; 0.6 mm threads on a 12 cm tile); other square tiles 256²
  // wide cathedral panels (materials.WIDE_TILE_M): 1536 × 768 over 1.2 × 0.42 m, the default wood tile's mm per texel
  // (at 768 × 384 the 2.2 mm rings were 2 texels apart and drew a moiré: Gauge r47 E)
  const [tw, th] = tile[0] === tile[1] ? (a.vein || a.kind === 'fabric' ? [512, 512] : [256, 256]) : a.wood && a.tileM ? [1536, 768] : [TEX.w, TEX.h];
  const wk = a.metallic >= 0.5 && !a.color2 && !a.anisotropy ? null : texWorkers(); // plain metals keep no maps (brushed ones a hairline roughness map)
  const tx = wk ? placeholderSet(a) : textureSet(a, tw, th);
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 1, metalness: a.metallic,
    map: dataTex(tx.color, tx.w, tx.h, true, tile), roughnessMap: dataTex(tx.rough, tx.w, tx.h, false, tile), bumpMap: dataTex(tx.bump, tx.w, tx.h, false, tile),
    bumpScale: a.kind === 'wood' ? 1.2 : a.kind === 'leather' ? 0.45 : a.kind === 'fabric' ? 0.7 : a.kind === 'metal' ? 0.06 : 0.6, // metal: a near-smooth bar (a strong bump read as hammered / wood-like streaks)
    clearcoat: a.clearcoat ?? 0, clearcoatRoughness: a.clearcoatRoughness ?? 0.3,
    // cloth / leather sheen is a pale rim of the yarn's own colour (not the darker accent colour)
    sheen: a.sheen ?? 0, sheenRoughness: a.kind === 'leather' ? 0.35 : 0.45, sheenColor: new THREE.Color().setRGB(...srgbToLinear(a.color)).lerp(new THREE.Color(1, 1, 1), a.kind === 'leather' ? 0 : 0.15), // a near-white rim read as a pale peach coat on leather
    anisotropy: a.anisotropy ?? 0,
    // oiled wood / leather / cloth reflect less than the default dielectric F0 at grazing angles (long tops read as wood, not as a sheen)
    specularIntensity: a.metallic ? 1 : a.kind === 'wood' ? 0.55 : a.kind === 'leather' ? 0.9 : a.kind === 'fabric' ? 0.4 : 1,
  });
  // set the lobes explicitly as well (the ?debug=view overlay reported sheen 0 on leather in one browser session;
  // these setters bump material.version so the program is rebuilt with the sheen / clearcoat chunks)
  m.clearcoat = a.clearcoat ?? 0; m.sheen = a.sheen ?? 0;
  // metals: a constant roughness (the overlay shows the true value) and no bump — a noise map read as a duller, brushed
  // or hammered surface; the colour map stays only where the look has a second colour (patina)
  if (a.metallic >= 0.5) {
    for (const k of ['bumpMap', 'metalnessMap', 'normalMap'] as const) { m[k]?.dispose(); m[k] = null; }
    if (a.anisotropy) {
      // brushed: hairline roughness streaks along the long axis (map holds absolute roughness, ±0.04); the anisotropy
      // tangent runs ACROSS the long axis (rotation 90°: uv u is the long axis, see grainUV), so reflections smear
      // sideways and keep their light-to-dark run along a leg
      m.roughness = 1; m.anisotropyRotation = Math.PI / 2;
    } else { m.roughnessMap?.dispose(); m.roughnessMap = null; m.roughness = a.roughness; }
    if (!a.color2) { m.map?.dispose(); m.map = null; m.color.setRGB(...srgbToLinear(a.color)); }
  }
  m.name = a.id;
  m.userData.appearance = a.id;
  m.userData.lobes = { clearcoat: a.clearcoat ?? 0, sheen: a.sheen ?? 0 };
  if (wk) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const swap = (t: TexSet) => { for (const [tex, data] of [[m.map, t.color], [m.roughnessMap, t.rough], [m.bumpMap, t.bump]] as const) if (tex) swapTextureData(tex, data, t.w, t.h); };
    const qid = ++jobSeq, fid = ++jobSeq;
    jobs.set(qid, { a, w: Math.max(16, tw / QUICK_DIV), h: Math.max(16, th / QUICK_DIV), full: false, done: (t) => {
      if (m.userData.texReady) return; // the full set already landed
      swap(t); m.userData.texQuick = true; texStat.quick++;
      if (!texStat.first) texStat.first = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
      for (const f of readyFns) f();
    } });
    jobs.set(fid, { a, w: tw, h: th, full: true, done: (t) => {
      swap(t); m.userData.texReady = true; texStat.ready++; texStat.last = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
      for (const f of readyFns) f();
    } });
    quickQ.push(qid); fullQ.push(fid);
    // dispatch on the next task, so every look created in this build has its quick job queued before the full ones go
    setTimeout(dispatch, 0);
    lastWorkerSign = Math.max(lastWorkerSign, t0); armWatchdog();
  } else { m.userData.texReady = true; if (m.map || m.roughnessMap || m.bumpMap) texStat.ready++; }
  cache.set(id, m);
  return m;
}
/** Linear base colour of an appearance (tests: the 3D view and Cycles use the same number). */
export const baseLinear = (id: string) => srgbToLinear(appearanceById(id).color);

/** a deterministic grain-tile start (metres along, across) for a part of this size (mm); 0, 0 for a zero size */
export function grainOffset(size: number[]): [number, number] {
  let h = 2166136261;
  for (const v of size) { h ^= Math.round(v * 10); h = Math.imul(h, 16777619) >>> 0; }
  if (!size.some((v) => v > 0)) return [0, 0];
  return [((h & 0xffff) / 0x10000) * 1.2, ((h >>> 16) / 0x10000) * 0.42];
}
/** Second UV set ("uv1") in metres, box-projected in the part's grain frame, so textures run along the long axis
 * without touching the geometry (poses keep updating the mesh transform). */
export function grainUV(g: THREE.BufferGeometry): void {
  if (g.getAttribute('uv1') && g.getAttribute('endGrain')) return;
  const { R, extent } = grainFrame(g), grainy = extent[0] >= END_GRAIN_ASPECT * extent[1];
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2), end = new Float32Array(pos.count);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3().setFromMatrix4(R);
  // parts of different sizes start at different places in the grain tile (a hash of the size, metres), so the back,
  // sides and shelves of a case don't all show the same cathedral at the same spot (Gauge r45 #14)
  g.computeBoundingBox(); const sz = g.boundingBox!.getSize(new THREE.Vector3()), off = grainOffset([sz.x, sz.y, sz.z]);
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(R);
    if (nor) n.fromBufferAttribute(nor, i).applyMatrix3(nm); else n.set(0, 0, 1);
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    const [u, v] = az >= ax && az >= ay ? [p.x, p.y] : ay >= ax ? [p.x, p.z] : [p.y, p.z];
    uv[i * 2] = u / 1000 + off[0]; uv[i * 2 + 1] = v / 1000 + off[1];
    // across the grain (a rounded edge blends in over its last 20°): the wood hook darkens it (liteAO END_GRAIN)
    end[i] = grainy ? THREE.MathUtils.smoothstep(ax, 0.82, 0.97) : 0;
  }
  g.setAttribute('endGrain', new THREE.BufferAttribute(end, 1));
  g.setAttribute('uv1', new THREE.BufferAttribute(uv, 2));
  // the same grain-aligned coordinates on channel 0: three builds the anisotropy tangent frame from vUv (channel 0),
  // so brushed metal follows the part's long axis on every face (the box's own uvs turn per face)
  g.setAttribute('uv', new THREE.BufferAttribute(uv.slice(), 2));
}
