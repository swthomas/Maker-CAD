/**
 * The app's real 3D view (src/extrudeView.ts ExtrudeView) in node, drawn by real WebGL2 through headless-gl (the `gl`
 * package: ANGLE in-process, no browser). jsdom supplies the DOM; the view's canvas gets a headless-gl context, so
 * ExtrudeView's own buildParts (materials, instancing, inlay / inner polygon offsets, edge lines, grid) and its
 * scene.onBeforeRender → syncClip run unchanged. Used by scripts/test-gl-view.mts.
 */
import { createGLFn } from './glBackend';
import { JSDOM } from 'jsdom';
import { APP_PANE, paneInsets, type Pane } from './appPane';

let installed = false;
type GL = WebGL2RenderingContext;
/** install the DOM globals once (before importing src/extrudeView) */
export function installDom(): void {
  if (installed) return; installed = true;
  const dom = new JSDOM('<!doctype html><div id="view" style="width:884px;height:1152px"></div>', { pretendToBeVisual: true, url: `http://localhost/?aa=0${process.env.VIEW_QUERY ?? ''}` });
  const w = dom.window as unknown as Record<string, unknown> & typeof globalThis;
  const g = globalThis as unknown as Record<string, unknown>;
  for (const k of ['window', 'document', 'location', 'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'Image', 'ImageData', 'localStorage', 'sessionStorage', 'getComputedStyle', 'DOMParser', 'Node', 'Event']) if (!(k in g) || k === 'window' || k === 'document' || k === 'location') { try { g[k] = (w as Record<string, unknown>)[k]; } catch { /* read-only */ } }
  if (!('navigator' in g)) g.navigator = w.navigator;
  g.self = g.window;
  g.requestAnimationFrame = () => 0; g.cancelAnimationFrame = () => {};
  (w as Record<string, unknown>).requestAnimationFrame = g.requestAnimationFrame; (w as Record<string, unknown>).cancelAnimationFrame = g.cancelAnimationFrame;
  g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  const C = (w as unknown as { HTMLCanvasElement: { prototype: Record<string, unknown> } }).HTMLCanvasElement.prototype;
  const ctx = new WeakMap<object, unknown>();
  C.getContext = function (this: { width: number; height: number }, kind: string, attrs?: Record<string, unknown>) {
    if (ctx.has(this)) return ctx.get(this);
    let c: unknown = null;
    if (kind === 'webgl2') c = createGLFn()(Math.max(1, this.width), Math.max(1, this.height), { ...(attrs ?? {}), createWebGL2Context: true, antialias: false, preserveDrawingBuffer: true }) as unknown as GL;
    else if (kind === '2d') c = fake2d(this);
    if (c) ctx.set(this, c);
    return c;
  };
}
/** a 2D context that draws nothing (stripe textures of the sketch solids; not used by imported parts) */
function fake2d(canvas: { width: number; height: number }) {
  return new Proxy({ canvas, getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), measureText: () => ({ width: 0 }), createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }), createPattern: () => null }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => {}), set: () => true });
}

import type * as THREE_NS from 'three';
type T = typeof THREE_NS;
/* eslint-disable @typescript-eslint/no-explicit-any */
export type View = {
  v: any; THREE: T; W: number; H: number; pane: Pane;
  /** the part id of each ID value (0 = background, GRID_ID = the floor grid) */
  ids: string[];
};
export const GRID_ID = 0xfffffe;
/** a real ExtrudeView on the pane's canvas (default: the app's own 884 × 1152 pane with the timeline strip), the panels
 * fed to the view's own inset provider, so ExtrudeView.refreshInsets sets the view offset the app has (35.5 px) */
export async function openView(pane: Pane = APP_PANE): Promise<View> {
  installDom();
  const THREE = await import('three');
  const { ExtrudeView } = await import('../../src/extrudeView');
  const host = document.getElementById('view')!, { W, H } = pane;
  Object.defineProperty(host, 'clientWidth', { value: W, configurable: true }); Object.defineProperty(host, 'clientHeight', { value: H, configurable: true });
  const log = console.log; console.log = () => {}; // the view's start-up line
  const v = new ExtrudeView(host as HTMLElement) as any;
  console.log = log;
  v.renderer.setPixelRatio(1); v.renderer.setSize(W, H, false); v.camera.aspect = W / H; v.camera.updateProjectionMatrix();
  v.setInsetProvider(() => paneInsets(pane));
  return { v, THREE, W, H, ids: [], pane };
}
/** place the view's camera (what OrbitControls would show for this eye and target) */
export function pose(V: View, pos: number[], target: number[], fov: number): void {
  const { v } = V;
  v.camera.fov = fov; v.camera.position.set(pos[0], pos[1], pos[2]); v.controls.target.set(target[0], target[1], target[2]);
  v.camera.lookAt(v.controls.target); v.camera.updateMatrixWorld(); v.refreshInsets();
}
type Swap = { o: any; mat: any; vis: boolean; colors?: any };
/** swap every drawn object's material for a flat ID colour that keeps the app material's depth state (polygon offset,
 * side, depth test / write); edge lines keep their depth but write no colour; returns an undo */
function idMaterials(V: View): () => void {
  const { v, THREE } = V, swaps: Swap[] = [];
  V.ids = [''];
  const col = (n: number) => new THREE.Color().setRGB((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, THREE.LinearSRGBColorSpace);
  const idOf = (id: string) => { V.ids.push(id); return V.ids.length - 1; };
  const flat = (m: any, n: number, vc = false) => new THREE.MeshBasicMaterial({ color: vc ? 0xffffff : col(n), toneMapped: false, fog: false, side: m.side, depthTest: m.depthTest, depthWrite: m.depthWrite, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits, transparent: false, visible: m.visible });
  v.scene.traverse((o: any) => {
    if (o === v.grid) { swaps.push({ o, mat: o.material, vis: o.visible }); o.material = new THREE.LineBasicMaterial({ color: col(GRID_ID), toneMapped: false, fog: false }); return; }
    if (o.parent === v.grid) return;
    const inParts = (() => { for (let p = o; p; p = p.parent) if (p === v.partsRoot || p === v.selRoot) return true; return false; })();
    if (!o.material) return;
    if (!inParts) { swaps.push({ o, mat: o.material, vis: o.visible }); o.visible = false; return; } // lights' helpers, contact shadow: not geometry
    if (o.isLineSegments || o.isLine) { swaps.push({ o, mat: o.material, vis: o.visible }); const m = o.material.clone(); m.colorWrite = false; o.material = m; return; }
    if (o.isInstancedMesh) {
      const ids: string[] = o.userData.partIds; const s: Swap = { o, mat: o.material, vis: o.visible, colors: o.instanceColor };
      o.instanceColor = null; ids.forEach((id: string, i: number) => o.setColorAt(i, col(idOf(id)))); o.instanceColor.needsUpdate = true;
      o.material = flat(s.mat, 0, true); swaps.push(s); return;
    }
    if (o.isMesh) { swaps.push({ o, mat: o.material, vis: o.visible }); o.material = flat(o.material, idOf(o.userData.partId ?? '?')); }
  });
  return () => { for (const s of swaps.reverse()) { if (s.o.material !== s.mat) s.o.material.dispose?.(); s.o.material = s.mat; s.o.visible = s.vis; if ('colors' in s) s.o.instanceColor = s.colors; } };
}
function readIds(V: View, rt: any): Uint32Array {
  const px = new Uint8Array(V.W * V.H * 4); V.v.renderer.readRenderTargetPixels(rt, 0, 0, V.W, V.H, px);
  const out = new Uint32Array(V.W * V.H); for (let i = 0; i < out.length; i++) out[i] = (px[4 * i] << 16) | (px[4 * i + 1] << 8) | px[4 * i + 2];
  return out;
}
export type IdPass = { app: Uint32Array; ref: Uint32Array; refNear: Uint8Array; clip: { near: number; far: number; nearest: number; inside: number } };
/**
 * The view's own frame as an ID image: the app scene and camera rendered by the app's renderer into a 24-bit depth
 * target, so scene.onBeforeRender → ExtrudeView.syncClip sets near / far exactly as in the browser. The reference is the
 * same scene (same materials' depth state) with syncClip bypassed (a copy of the camera), drawn back to front in depth
 * slices [z0, 8·z0], [8·z0, 64·z0], … with the depth buffer cleared between slices (far/near = 8 in each: no clip, no
 * precision loss); the first slice is [0.01, 1] mm, so pixels whose nearest geometry is within the 1 mm floor are known.
 */
export function idPass(V: View, sliceK = 8): IdPass {
  const { v, THREE, W, H } = V, r = v.renderer;
  const undo = idMaterials(V);
  const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true, stencilBuffer: false });
  const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), bg = v.scene.background, env = v.scene.environment;
  r.setClearColor(0x000000, 1); v.scene.background = null;
  try {
    r.setRenderTarget(rt); r.clear(); r.render(v.scene, v.camera);
    const app = readIds(V, rt);
    const clip = { ...v.clip };
    const cam = v.camera.clone(); cam.matrixWorld.copy(v.camera.matrixWorld);
    const far = clip.far * 4 + 1e4, slices: [number, number][] = [[0.01, 1]];
    for (let z = 1; z < far; z *= sliceK) slices.push([z, z * sliceK]);
    r.autoClear = false; r.clear(true, true, true);
    let refNear = new Uint8Array(W * H);
    for (const [n, f] of slices.reverse()) {
      cam.near = n; cam.far = f; cam.updateProjectionMatrix(); r.clearDepth(); r.render(v.scene, cam);
      if (n === 0.01) { const all = readIds(V, rt); r.clear(true, true, true); r.render(v.scene, cam); const near1 = readIds(V, rt); refNear = Uint8Array.from(near1, (x) => (x ? 1 : 0)); const merged = all.map((x, i) => (near1[i] ? near1[i] : x)); r.autoClear = true; return { app, ref: merged, refNear, clip }; }
    }
    throw new Error('no first slice');
  } finally { r.autoClear = true; r.setRenderTarget(null); rt.dispose(); r.setClearColor(cc, ca); v.scene.background = bg; v.scene.environment = env; undo(); }
}
/** pixels that differ between the app frame and the reference, and how many of them are geometry within 1 mm of the eye */
export function diff(p: IdPass): { drawn: number; refDrawn: number; wrong: number; wrongNear: number; gridRef: number; gridWrong: number } {
  let drawn = 0, refDrawn = 0, wrong = 0, wrongNear = 0, gridRef = 0, gridWrong = 0;
  for (let i = 0; i < p.app.length; i++) {
    if (p.app[i]) drawn++; if (p.ref[i]) refDrawn++; if (p.ref[i] === GRID_ID) gridRef++;
    if (p.app[i] !== p.ref[i]) { wrong++; if (p.refNear[i]) wrongNear++; if (p.ref[i] === GRID_ID || p.app[i] === GRID_ID) gridWrong++; }
  }
  return { drawn, refDrawn, wrong, wrongNear, gridRef, gridWrong };
}

/**
 * Inner-part samples: the view's frame with every part flat black except `mark` (flat white), each keeping its app
 * material's depth state (polygon offset, side), in a multisampled (MSAA ×samples) 24-bit depth target. A resolved pixel
 * with any white in it means a marked part won at least one sample there (Gauge r18c: the end block winning 1–2 MSAA
 * samples along the sleeve corner, the dots).
 */
export function markPass(V: View, mark: (id: string) => boolean, samples = 4): { px: Uint8Array; marked: number; maxLevel: number } {
  const { v, THREE, W, H } = V, r = v.renderer, swaps: Swap[] = [];
  const flat = (m: any, white: boolean, vc = false) => new THREE.MeshBasicMaterial({ color: vc ? 0xffffff : white ? 0xffffff : 0x000000, toneMapped: false, fog: false, side: m.side, depthTest: m.depthTest, depthWrite: m.depthWrite, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits });
  const white = new THREE.Color(1, 1, 1), black = new THREE.Color(0, 0, 0);
  v.scene.traverse((o: any) => {
    if (!o.material) return;
    const inParts = (() => { for (let p = o; p; p = p.parent) if (p === v.partsRoot || p === v.selRoot) return true; return false; })();
    if (!inParts) { swaps.push({ o, mat: o.material, vis: o.visible }); if (o !== v.grid && o.parent !== v.grid) o.visible = false; else o.material = new THREE.LineBasicMaterial({ color: 0 }); return; }
    if (o.isLineSegments || o.isLine) { swaps.push({ o, mat: o.material, vis: o.visible }); const m = o.material.clone(); m.colorWrite = false; o.material = m; return; }
    if (o.isInstancedMesh) { const s: Swap = { o, mat: o.material, vis: o.visible, colors: o.instanceColor }; o.instanceColor = null; (o.userData.partIds as string[]).forEach((id, i) => o.setColorAt(i, mark(id) ? white : black)); o.instanceColor.needsUpdate = true; o.material = flat(s.mat, false, true); swaps.push(s); return; }
    if (o.isMesh) { swaps.push({ o, mat: o.material, vis: o.visible }); o.material = flat(o.material, mark(o.userData.partId ?? '')); }
  });
  const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true, stencilBuffer: false, samples });
  const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), bg = v.scene.background;
  r.setClearColor(0x000000, 1); v.scene.background = null;
  try {
    r.setRenderTarget(rt); r.clear(); r.render(v.scene, v.camera);
    const px = new Uint8Array(W * H * 4); r.readRenderTargetPixels(rt, 0, 0, W, H, px);
    let marked = 0, maxLevel = 0; for (let i = 0; i < W * H; i++) { const g = px[4 * i + 1]; if (g >= 32) marked++; maxLevel = Math.max(maxLevel, g); }
    return { px, marked, maxLevel };
  } finally { r.setRenderTarget(null); rt.dispose(); r.setClearColor(cc, ca); v.scene.background = bg; for (const s of swaps.reverse()) { if (s.o.material !== s.mat) s.o.material.dispose?.(); s.o.material = s.mat; s.o.visible = s.vis; if ('colors' in s) s.o.instanceColor = s.colors; } }
}

/**
 * The view's edge lines as drawn: parts flat black (their depth state kept), the view's own part-edge LineSegments
 * white, and optional extra segments (world xyz pairs) red, with the same depth test; single-sampled. Counts the white and
 * red pixels that survive the depth test.
 */
export function edgePass(V: View, extra: number[] = []): { white: number; red: number; px: Uint8Array } {
  const { v, THREE, W, H } = V, r = v.renderer, swaps: Swap[] = [];
  v.scene.traverse((o: any) => {
    if (!o.material) return;
    const inParts = (() => { for (let p = o; p; p = p.parent) if (p === v.partsRoot || p === v.selRoot) return true; return false; })();
    swaps.push({ o, mat: o.material, vis: o.visible });
    if (!inParts) { if (o !== v.grid && o.parent !== v.grid) o.visible = false; else o.material = new THREE.LineBasicMaterial({ color: 0 }); return; }
    const m = o.material;
    if (o.isLineSegments || o.isLine) { o.material = new THREE.LineBasicMaterial({ color: 0xffffff, toneMapped: false, depthTest: m.depthTest, depthWrite: m.depthWrite, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits }); return; }
    o.material = new THREE.MeshBasicMaterial({ color: 0, toneMapped: false, side: m.side, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits });
    if (o.isInstancedMesh) { (swaps[swaps.length - 1] as Swap).colors = o.instanceColor; o.instanceColor = null; }
  });
  let add: any = null;
  if (extra.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(extra, 3)); add = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xff0000, toneMapped: false })); add.renderOrder = 10; v.partsRoot.add(add); }
  const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true, stencilBuffer: false });
  const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), bg = v.scene.background;
  r.setClearColor(0x000000, 1); v.scene.background = null;
  try {
    r.setRenderTarget(rt); r.clear(); r.render(v.scene, v.camera);
    const px = new Uint8Array(W * H * 4); r.readRenderTargetPixels(rt, 0, 0, W, H, px);
    let white = 0, red = 0; for (let i = 0; i < W * H; i++) { if (px[4 * i] > 200 && px[4 * i + 1] > 200) white++; else if (px[4 * i] > 200) red++; }
    return { white, red, px };
  } finally {
    r.setRenderTarget(null); rt.dispose(); r.setClearColor(cc, ca); v.scene.background = bg;
    if (add) { v.partsRoot.remove(add); add.geometry.dispose(); add.material.dispose(); }
    for (const s of swaps.reverse()) { if (s.o.material !== s.mat) s.o.material.dispose?.(); s.o.material = s.mat; s.o.visible = s.vis; if ('colors' in s) s.o.instanceColor = s.colors; }
  }
}

/**
 * The real depth step of this renderer's 24-bit depth target (Gauge r18d tools/depthstep): 16 × 16 pairs of parallel,
 * tilted quads at depth ≈ z, the second `gap` mm farther and drawn after it with the app's LessEqual depth test; the
 * fraction of the nearer quads' pixels the farther quad wins is where both quantise to the same depth value. Returns
 * that fraction. `tilt` is the range of the quads' tilt about the camera's x axis (rad), `seed0` the layout's seed;
 * `gap` may be a function of θ, each pair's angle between its normal and the view axis.
 */
export function fartherWins(V: View, near: number, far: number, z: number, gap: number | ((theta: number) => number), fov = 30, tilt: [number, number] = [0.05, 0.45], seed0 = 11): number {
  const { v, THREE, W, H } = V, r = v.renderer;
  const cam = new THREE.PerspectiveCamera(fov, W / H, near, far); cam.position.set(0, 0, 0); cam.lookAt(0, 0, -1); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const sc = new THREE.Scene(); let seed = seed0; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const N = 16, tf = Math.tan((fov / 2) * Math.PI / 180), red = new THREE.MeshBasicMaterial({ color: 0xff0000, toneMapped: false }), green = new THREE.MeshBasicMaterial({ color: 0x00ff00, toneMapped: false });
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const zz0 = z * (0.97 + 0.03 * rnd()), tl = tilt[0] + (tilt[1] - tilt[0]) * rnd(), cx = ((i + 0.5) / N * 2 - 1) * tf * zz0 * cam.aspect * 0.9, cy = ((j + 0.5) / N * 2 - 1) * tf * zz0 * 0.9, s = tf * zz0 / N * 0.8, ty = Math.tan(tl);
    // θ: the angle between the quads' normal (0, ty, 1) and the camera's view axis (0, 0, −1), i.e. the tilt: what sets
    // the depth's slope across the screen, which the depth interpolation has to follow
    const th = Math.atan(ty), dg = typeof gap === 'number' ? gap : gap(th);
    if (!(dg >= 0)) continue; // a gap function's NaN: this pair is outside what is measured (e.g. θ > 85°)
    for (const [dz, mat, order] of [[0, red, 0], [dg, green, 1]] as const) {
      const zz = zz0 + dz, P = new Float32Array([cx - s, cy - s, -(zz - s * ty), cx + s, cy - s, -(zz - s * ty), cx + s, cy + s, -(zz + s * ty), cx - s, cy - s, -(zz - s * ty), cx + s, cy + s, -(zz + s * ty), cx - s, cy + s, -(zz + s * ty)]);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = order; sc.add(m);
    }
  }
  const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true, stencilBuffer: false });
  const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); r.setClearColor(0x000000, 1);
  try {
    // pass 1: the nearer quads alone, the pixels they cover. The farther quads' projection is smaller but shifted
    // towards the view centre by x · gap / z, so near their centre-side edges they show past the nearer quad: that is
    // perspective, not depth, so only pixels the nearer quads cover count.
    const px = new Uint8Array(W * H * 4);
    sc.children.forEach((m: any) => { m.visible = m.material === red; });
    r.setRenderTarget(rt); r.clear(); r.render(sc, cam); r.readRenderTargetPixels(rt, 0, 0, W, H, px);
    const cover = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) cover[i] = px[4 * i] > 200 ? 1 : 0;
    sc.children.forEach((m: any) => { m.visible = true; });
    r.clear(); r.render(sc, cam); r.readRenderTargetPixels(rt, 0, 0, W, H, px);
    let n = 0, gr = 0; for (let i = 0; i < W * H; i++) { if (!cover[i]) continue; n++; if (px[4 * i + 1] > 200 && px[4 * i] < 50) gr++; }
    return gr / Math.max(1, n);
  } finally { r.setRenderTarget(null); rt.dispose(); r.setClearColor(cc, ca); sc.traverse((o: any) => o.geometry?.dispose()); red.dispose(); green.dispose(); }
}

/**
 * Of the pixels where the app frame and the reference disagree, those where the two parts' surfaces coincide (both hit
 * within `eps` mm along the pixel's ray: touching coplanar faces, e.g. the rb1 leg's internal cores, whose winner is a
 * depth tie either way). Raycast through the pixel centre with the view's own meshes and materials (back faces culled).
 */
export function coincidentPixels(V: View, p: IdPass, eps = 0.01): number {
  const { v, THREE, W, H } = V, rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let n = 0;
  for (let i = 0; i < p.app.length; i++) {
    const a = p.app[i], b = p.ref[i];
    if (a === b || !a || !b || a === GRID_ID || b === GRID_ID) continue;
    const x = i % W, y = Math.floor(i / W);
    ndc.set(((x + 0.5) / W) * 2 - 1, ((y + 0.5) / H) * 2 - 1); rc.setFromCamera(ndc, v.camera);
    const hits = rc.intersectObject(v.partsRoot, true).filter((h: any) => (h.object as any).isMesh && !(h.object as any).isLineSegments);
    const idOf = (h: any) => (h.object.isInstancedMesh ? h.object.userData.partIds[h.instanceId] : h.object.userData.partId);
    const da = hits.find((h: any) => idOf(h) === V.ids[a])?.distance, db = hits.find((h: any) => idOf(h) === V.ids[b])?.distance;
    if (da !== undefined && db !== undefined && Math.abs(da - db) < eps) n++;
  }
  return n;
}

/**
 * How much of some parts the view's frame shows against the same frame with other parts (their hosts) hidden: an inlay
 * flush with its host must show wherever it would with the host gone (Gauge r18f M43: inlay offset factor 0 lost 617 k
 * stripe px on SwiftShader). Counts per part id, single-sampled ID frames.
 */
export function shownVsAlone(V: View, ids: string[], hide: string[]): { shown: number; alone: number } {
  const count = () => { const a = idPass(V).app, want = new Set(ids); let n = 0; for (const x of a) if (want.has(V.ids[x])) n++; return n; };
  const shown = count(), hidden: any[] = [];
  for (const id of hide) { const m = V.v.partMeshes.get(id); if (m && m.visible && !m.isInstancedMesh) { m.visible = false; hidden.push(m); } }
  try { return { shown, alone: count() }; } finally { for (const m of hidden) m.visible = true; }
}

/**
 * Kept edge lines that show through a surface (Gauge r18f item 5, his tools/edgeshow). The view's frame with parts flat
 * black (their depth state kept) and the view's edge lines drawn in their part's ID colour (ExtrudeView.edgeOwners), same
 * depth test: each lit pixel is owned by the line that won it. On the owner's segments within 0.75 px of the pixel's
 * ray, the point nearest that ray is hidden when a ray from the eye to it hits one of the view's surfaces `behindMm` or
 * more before reaching it. A lit pixel whose owner's candidate points are all hidden is a line showing through a surface
 * (the r18b sleeve-corner dots: a 1-px line keeps its depth across its width while the faces beside it recede).
 */
export function edgeShow(V: View, behindMm = 0.3): { lit: number; behind: number; maxBehind: number; byPart: Record<string, number>; at: number[]; onEdge: number; detail: { x: number; y: number; owner: string; hidden: number; by: string; seg: number[] }[] } {
  const { v, THREE, W, H } = V, r = v.renderer, swaps: Swap[] = [];
  let lines: any = null; v.partsRoot.traverse((o: any) => { if (o.userData?.partEdges) lines = o; });
  const owners: string[] = v.edgeOwners ?? [], ids = [...new Set(owners)], idx = new Map(ids.map((id, i) => [id, i + 1]));
  if (!lines || owners.length * 2 !== lines.geometry.getAttribute('position').count) throw new Error('edgeShow: no edge lines, or edgeOwners does not match them');
  v.scene.traverse((o: any) => {
    if (!o.material || o === lines) return;
    const inParts = (() => { for (let p = o; p; p = p.parent) if (p === v.partsRoot || p === v.selRoot) return true; return false; })();
    swaps.push({ o, mat: o.material, vis: o.visible });
    if (!inParts || o.isLineSegments || o.isLine) { o.visible = false; return; }
    const m = o.material; o.material = new THREE.MeshBasicMaterial({ color: 0, toneMapped: false, side: m.side, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits });
    if (o.isInstancedMesh) { (swaps[swaps.length - 1] as Swap).colors = o.instanceColor; o.instanceColor = null; }
  });
  const pos0 = lines.geometry.getAttribute('position').array as Float32Array, col = new Float32Array(pos0.length);
  owners.forEach((id, s) => { const n = idx.get(id)!; for (const k of [0, 1]) { const o = (2 * s + k) * 3; col[o] = ((n >> 16) & 255) / 255; col[o + 1] = ((n >> 8) & 255) / 255; col[o + 2] = (n & 255) / 255; } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos0, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const lm = lines.material, idLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false, depthTest: lm.depthTest, depthWrite: true }));
  idLines.matrixAutoUpdate = false; idLines.matrix.copy(lines.matrix); lines.parent.add(idLines); lines.visible = false;
  const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true, stencilBuffer: false });
  const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), bg = v.scene.background, px = new Uint8Array(W * H * 4);
  r.setClearColor(0x000000, 1); v.scene.background = null;
  try { r.setRenderTarget(rt); r.clear(); r.render(v.scene, v.camera); r.readRenderTargetPixels(rt, 0, 0, W, H, px); }
  finally {
    r.setRenderTarget(null); rt.dispose(); r.setClearColor(cc, ca); v.scene.background = bg;
    lines.parent.remove(idLines); g.dispose(); idLines.material.dispose(); lines.visible = true;
    for (const s of swaps.reverse()) { if (s.o.material !== s.mat) s.o.material.dispose?.(); s.o.material = s.mat; s.o.visible = s.vis; if ('colors' in s) s.o.instanceColor = s.colors; }
  }
  const W4 = new THREE.Vector3(), pos = new Float64Array(pos0.length); lines.updateMatrixWorld(true);
  for (let k = 0; k < pos0.length; k += 3) { W4.set(pos0[k], pos0[k + 1], pos0[k + 2]).applyMatrix4(lines.matrixWorld); pos[k] = W4.x; pos[k + 1] = W4.y; pos[k + 2] = W4.z; }
  const segsOf = new Map<number, number[]>(); owners.forEach((id, s) => { const n = idx.get(id)!; (segsOf.get(n) ?? segsOf.set(n, []).get(n)!).push(s); });
  const rc = new THREE.Raycaster(), r2 = new THREE.Raycaster(), ndc = new THREE.Vector2(), a = new THREE.Vector3(), b = new THREE.Vector3(), pr = new THREE.Vector3(), ps = new THREE.Vector3(), eye = new THREE.Vector3();
  v.camera.getWorldPosition(eye); const fwd = v.camera.getWorldDirection(new THREE.Vector3());
  const pxAt = (d: number) => (2 * d * Math.tan((v.camera.fov * Math.PI) / 360)) / H;
  const meshes: any[] = []; v.partsRoot.traverse((o: any) => { if (o.isMesh && !o.isLineSegments && o.visible) meshes.push(o); });
  const hiddenBy = (q: any) => { const L = q.distanceTo(eye); r2.set(eye, q.clone().sub(eye).normalize()); r2.far = L; const h = r2.intersectObjects(meshes, false).find((x: any) => x.point.clone().sub(eye).dot(fwd) > v.camera.near); return h ? L - h.distance : 0; };
  const visibleEdgeNear = (ray: any, own: number) => {
    for (const [m, segs] of segsOf) {
      if (m === own) continue;
      for (const s of segs) {
        const k = 6 * s; a.set(pos[k], pos[k + 1], pos[k + 2]); b.set(pos[k + 3], pos[k + 4], pos[k + 5]);
        const d2 = ray.ray.distanceSqToSegment(a, b, pr, ps);
        if (d2 <= pxAt(pr.distanceTo(ray.ray.origin)) ** 2 && hiddenBy(ps) < behindMm) return true;
      }
    }
    return false;
  };
  let lit = 0, behind = 0, maxBehind = 0, onEdge = 0; const byPart: Record<string, number> = {}, at: number[] = [], detail: { x: number; y: number; owner: string; hidden: number; by: string; seg: number[] }[] = [];
  const partOf = (h: any) => { const o = h?.object; return !o ? '' : o.isInstancedMesh ? o.userData.partIds?.[h.instanceId] ?? '?' : o.userData.partId ?? '?'; };
  for (let i = 0; i < W * H; i++) {
    const n = (px[4 * i] << 16) | (px[4 * i + 1] << 8) | px[4 * i + 2];
    if (!n || !segsOf.has(n)) continue;
    lit++;
    const x = i % W, y = Math.floor(i / W); ndc.set(((x + 0.5) / W) * 2 - 1, ((y + 0.5) / H) * 2 - 1); rc.setFromCamera(ndc, v.camera);
    let cands = 0, hiddenMin = Infinity, by = '', bySeg: number[] = [];
    for (const s of segsOf.get(n)!) {
      const k = 6 * s; a.set(pos[k], pos[k + 1], pos[k + 2]); b.set(pos[k + 3], pos[k + 4], pos[k + 5]);
      const d2 = rc.ray.distanceSqToSegment(a, b, pr, ps), t = pr.distanceTo(rc.ray.origin);
      if (d2 > (0.75 * pxAt(t)) ** 2) continue;
      cands++;
      const L = ps.distanceTo(eye); r2.set(eye, ps.clone().sub(eye).normalize()); r2.far = L;
      // a surface nearer than the near plane is clipped away, so it hides nothing
      const h = r2.intersectObjects(meshes, false).find((q: any) => q.point.clone().sub(eye).dot(fwd) > v.camera.near);
      if ((h ? L - h.distance : 0) < hiddenMin) { hiddenMin = h ? L - h.distance : 0; by = partOf(h); bySeg = [pos[k], pos[k + 1], pos[k + 2], pos[k + 3], pos[k + 4], pos[k + 5]]; }
      if (hiddenMin < behindMm) break;
    }
    // a pixel within 1 px of an edge the view does draw visibly (any part's) is that edge's own line: no dot shows
    if (cands && hiddenMin >= behindMm && visibleEdgeNear(rc, n)) { onEdge++; continue; }
    if (cands && hiddenMin >= behindMm) { behind++; maxBehind = Math.max(maxBehind, hiddenMin); byPart[ids[n - 1]] = (byPart[ids[n - 1]] ?? 0) + 1; at.push(i); detail.push({ x, y: H - 1 - y, owner: ids[n - 1], hidden: hiddenMin, by, seg: bySeg }); }
  }
  return { lit, behind, maxBehind, byPart, at, onEdge, detail };
}

/**
 * Gauge r18g (M54g): the view's frame against the same frame with every trimmed part drawn as its whole box. A trimmed part
 * (a biased inlay, an inner part: ExtrudeView.syncTrims) leaves out the faces buried in another solid, and draws the whole
 * box while the eye is inside that solid's oriented box, where the left-out faces could be seen. With the eye inside the
 * covering solid the two frames must be the same image. The control forces the whole geometry (the trimmed geometry's
 * userData.fullGeometry) on every trimmed mesh, independently of the view's own trim list (which is what a bug would empty),
 * drawn through a camera clone so syncTrims / syncClip do not run again. Returns the differing pixels, by `app for whole`.
 * With `margin` the control is instead the rule itself, written out here: a trimmed mesh is whole when the eye is within
 * `margin` mm of one of its covers' boxes (syncTrims uses 1), trimmed otherwise; this is the check for a pose near a cover's
 * boundary, where the whole-everything control would differ from a correct view in the parts whose own covers are elsewhere.
 */
export function trimmedVsWhole(V: View, margin?: number): { wrong: number; drawn: number; pairs: Map<string, number> } {
  const { v, THREE, W, H } = V, r = v.renderer;
  const undo = idMaterials(V);
  const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true, stencilBuffer: false });
  const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), bg = v.scene.background, env = v.scene.environment;
  const swapped: [any, any][] = [];
  r.setClearColor(0x000000, 1); v.scene.background = null;
  try {
    r.setRenderTarget(rt); r.clear(); r.render(v.scene, v.camera);
    const app = readIds(V, rt);
    if (margin === undefined) v.partsRoot.traverse((o: any) => { const f = o.isMesh && o.geometry?.userData?.fullGeometry; if (f && o.geometry !== f) { swapped.push([o, o.geometry]); o.geometry = f; } });
    else {
      const e = v.camera.getWorldPosition(new THREE.Vector3()).applyMatrix4(v.partsRoot.matrixWorld.clone().invert());
      for (const t of (v as any).trims) { const g = t.covers.some((c: any) => c.inBox(e, margin)) ? t.full : t.trim; if (t.mesh.geometry !== g) { swapped.push([t.mesh, t.mesh.geometry]); t.mesh.geometry = g; } }
    }
    const cam = v.camera.clone(); cam.matrixWorld.copy(v.camera.matrixWorld); cam.updateProjectionMatrix();
    r.clear(); r.render(v.scene, cam);
    const whole = readIds(V, rt);
    let wrong = 0, drawn = 0; const pairs = new Map<string, number>(), nm = (x: number) => (x === 0 ? 'background' : x === GRID_ID ? 'grid' : V.ids[x]);
    for (let i = 0; i < app.length; i++) {
      if (whole[i]) drawn++;
      if (app[i] !== whole[i]) { wrong++; const k = `${nm(app[i])} for ${nm(whole[i])}`; pairs.set(k, (pairs.get(k) ?? 0) + 1); }
    }
    return { wrong, drawn, pairs };
  } finally { for (const [o, g] of swapped) o.geometry = g; r.setRenderTarget(null); rt.dispose(); r.setClearColor(cc, ca); v.scene.background = bg; v.scene.environment = env; undo(); }
}
