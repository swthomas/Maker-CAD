/** Test double for src/extrudeView.ts (jsdom has no WebGL). Records what the app would render. */
import * as THREE from 'three';
import { partGeometry } from '../../src/exportMesh';
import { appearanceForPart, DEFAULT_APPEARANCE } from '../../src/render/materials';
import { chairItems, meshItem, type RenderItem } from '../../src/render/renderScene';
type Resolver = (m: { kind: string; id: string; name: string; part?: unknown }) => string;
export const defaultAppearance: Resolver = (m) => (m.kind === 'chair' && m.part ? appearanceForPart(m.part as never) : DEFAULT_APPEARANCE);
export class ExtrudeView {
  static last: ExtrudeView;
  solids: unknown[] = []; bodies: unknown[] | null = null; chair: unknown[] = []; visible = true;
  constructor() { ExtrudeView.last = this; (globalThis as any).__view = this; }
  setPickHandler() {}
  clearSelection() { return false; }
  setSolids(s: unknown[], bodies?: unknown[] | null) { this.solids = s; this.bodies = bodies ?? null; }
  setChair(p: unknown[]) { this.chair = p; }
  setChairVisible(v: boolean) { this.visible = v; }
  frame() {}
  parts: unknown[] = []; partPiece: unknown = null; partSel: string[] = []; framed = 0; partPick: ((id: string | null, shift: boolean) => void) | null = null;
  /** the real view's rebuild key (parts + slot materials): `builds` counts what would rebuild geometry */
  builds = 0; buildKeys: string[] = []; private partsKey = '';
  setParts(p: unknown[], piece: unknown, sel: string[] = []) {
    this.parts = p; this.partPiece = piece; this.partSel = sel;
    const pc = piece as { materials?: unknown; ext?: { materials?: unknown } } | null;
    const key = JSON.stringify([p, pc?.materials ?? null, pc?.ext?.materials ?? null, true]);
    if (key !== this.partsKey) { const empty = !this.partsKey || !this.parts.length; this.partsKey = key; if (!p.length && empty && this.builds === 0) return; this.builds++; this.buildKeys.push(key); if (this.buildKeys.length > 4) this.buildKeys.shift(); }
  }
  setPartPickHandler(fn: (id: string | null, shift: boolean) => void) { this.partPick = fn; }
  frameParts() { this.framed++; }
  kernel: any = null; views: string[] = []; nav = 'orbit'; orbits = 0;
  setKernelBodies(out: unknown) { this.kernel = out; }
  setView(v: string) { this.views.push(v); }
  setNavMode(m: string) { this.nav = m; }
  onCamera(fn: (q: { x: number; y: number; z: number; w: number }) => void) { fn({ x: 0, y: 0, z: 0, w: 1 }); }
  orbitBy() { this.orbits++; }
  fits = 0; kernelFrames = 0; steps: string[] = [];
  fit() { this.fits++; }
  frameKernel() { this.kernelFrames++; }
  stepView(s: string) { this.steps.push(s); }
  kernelBounds() { return null; }
  insetFn: (() => any) | null = null; insetRefreshes = 0;
  setInsetProvider(fn: () => any) { this.insetFn = fn; }
  refreshInsets() { this.insetRefreshes++; }
  get currentInsets() { return this.insetFn?.(); }
  asm: { inst: { id: string; name: string; body: string }[]; poses: Map<string, any>; clashing: Set<string> } | null = null; asmCalls = 0;
  setAssembly(_o: unknown, inst: any[], poses: Map<string, any>, clashing: Set<string>) { this.asm = { inst, poses, clashing }; this.asmCalls++; }
  pickFn: ((p: any) => void) | null = null; pickFilter = 'any';
  setPickMode(fn: ((p: any) => void) | null, filter = 'any') { this.pickFn = fn; this.pickFilter = filter; }
  section: { meshes: any[] | null; plane: any; box: any } | null = null; sectionCalls = 0;
  setSection(meshes: any[] | null, plane: any, box: any) { this.section = meshes ? { meshes, plane, box } : null; this.sectionCalls++; }
  overlay: any = {}; overlayCalls = 0;
  setInspectOverlay(o: any) { this.overlay = o; this.overlayCalls++; }
  // ——— photoreal / display modes (same API as the real view; renderItems built from what was recorded) ———
  displayMode = 'shaded'; modes: string[] = []; resolver: Resolver = defaultAppearance; resolverCalls = 0; env = 'studio'; ao = true;
  setDisplayMode(m: string) { this.displayMode = m; this.modes.push(m); }
  setEnvironment(n: string) { this.env = n; }
  setAmbientOcclusion(on: boolean) { this.ao = on; }
  setAppearanceResolver(fn: Resolver) { this.resolver = fn; this.resolverCalls++; }
  renderItems(): RenderItem[] {
    const out: RenderItem[] = [];
    if (this.visible) out.push(...chairItems(this.chair as never, (p) => partGeometry(p as never)).map((it, i) => ({ ...it, appearance: this.resolver({ kind: 'chair', id: it.id, name: it.name, part: (this.chair as unknown[])[i] }) })));
    for (const b of (this.kernel?.bodies ?? []) as { id: string; name: string; position: Float32Array; index?: Uint32Array }[]) {
      const it = meshItem(`body:${b.id}`, b.name, b.position, new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(650, 0, 0), DEFAULT_APPEARANCE, b.index);
      out.push({ ...it, appearance: this.resolver({ kind: 'body', id: b.id, name: b.name }) });
    }
    return out;
  }
  cameraState() { return { eye: [1280, 860, 1560] as [number, number, number], target: [0, 430, 40] as [number, number, number], fovDeg: 40 }; }
}
