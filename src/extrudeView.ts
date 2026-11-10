import { dialogOverlap, markPhase, phase, phasesDuring } from './mainThread';
import * as THREE from 'three';
import { perfOff, perfOffList } from './perfFlags';
import { addLights } from './viewLights';
import type { DecoPart } from './decoGeometry';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { partGeometry, solidGeometry, solidPosition } from './exportMesh';
import { fillAssemblyGroup, fillKernelGroup, kernelBox, kernelRootTransform } from './kernel/sceneGroup';
import { FIRST_BODY_MARGIN, framePose, insetFrame, NO_INSETS, rotateStep, VIEW_DIRS, type Insets, type ViewName } from './viewMath';
import type { KernelOut } from './kernel/mesh';
import { pick3d, type PickOpts } from './inspect/pick';
import type { Pick } from './inspect/measure';
import type { SectionMesh, SectionPlane } from './inspect/section';
import { fillOverlayGroup, fillSectionGroup, type InspectOverlay } from './inspect/inspectScene';
import type { PosedPart } from './recliner';
import type { Solid } from './types';
import type { Body } from './bodies';
import { bodyGeometry } from './sceneBodies';
import type { MaterialDef, PartDef, PieceState } from './importFormat/types';
import { buriedInlayFaces, hasDrawnEdges, hexToNum, materialColor, materialOf, partMatrix, partsBox, pocketHoldsInlay, viewGeometry, geometryWorldBox } from './parts3d';
import { csgReady, onCSGReady } from './csg';
import { flushInlayNudge, flushInlays } from './importFormat/shape';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeGrid, sceneClip } from './sceneClip';
import { INLAY_OFFSET, INNER_OFFSET, buriedBoxFaces, innerBoxParts } from './innerParts';
import { dropBuried, solidOf, type Solid as EdgeSolid } from './buriedEdges';
import { bevelRadius, isSoftwareRenderer, LITE_ENV_INTENSITY, METAL_LITE_ENV, metalEnvYaw, metalF0Lift, metalParallaxK, METAL_PARALLAX_MAX, metalPartRadius, metalStudioSphere, metalWarmEnv, STONE_LITE_ENV, WOOD_LITE_ENV, stoneLiteGain, woodToeLift } from './render/liteLights';
export { bevelRadius, METAL_LITE_ENV } from './render/liteLights';
import { contactShadow } from './render/contactShadow';
import { RealisticRig, type DisplayMode } from './render/realisticView';
import { aoUniforms, AO_K, setAoBoxes, setGapBoxes, withCaseAO } from './render/liteAO';
import { applyExtrudeViewAo } from './render/gapAoSelect';
import { grainUV, onTexturesReady, physicalMaterial, texturesPending, textureStatus } from './render/threeMaterials';
import { appearanceById, appearanceForPart, DEFAULT_APPEARANCE, lookForPart, lookMeanLinear } from './render/materials';
import type { RenderItem } from './render/renderScene';

/** What a mesh in the 3D view is, for its appearance (material picker) and the photoreal export. */
export interface MeshInfo { kind: 'chair' | 'body' | 'instance' | 'part' | 'solid'; id: string; name: string; part?: PosedPart }
export type AppearanceResolver = (m: MeshInfo) => string;
/** Quality tiers for motion frames, best first (still frames are always full resolution, full looks, anti-aliased).
 * No tier turns lights off: a light's visibility changes NUM_DIR_LIGHTS, which recompiles every program (that tier
 * measured slower than the one above it). Both lobe variants are pre-compiled (warmVariants), so trimming the
 * clearcoat / sheen of plain looks costs no compile. */
export const QUALITY_TIERS = [
  { label: 'full', scale: 1, lobes: true, shadows: true, ao: true },
  { label: '¾ res', scale: 0.75, lobes: true, shadows: true, ao: true },
  { label: '½ res, plain looks without clearcoat / sheen (leather & metal keep theirs), no shadows / AO', scale: 0.5, lobes: false, shadows: false, ao: false },
  { label: '⅜ res, plain looks', scale: 0.375, lobes: false, shadows: false, ao: false },
] as const;
/** default viewing direction for imported parts (target → camera) and the fit margin on the bounding sphere */
export const PARTS_VIEW_DIR: [number, number, number] = [0.95, 0.55, 1.25];
export const PARTS_FIT_MARGIN = 1.08;
/** ?debug=view overlay expanded (remembered) */
const DEBUG_OPEN_KEY = 'maker-cad.view.debug.open';
/** a camera that moves less than this many screen pixels in a tick is at rest (damping tails end here) */
export const SETTLE_PX = 0.15;
/** still frame this long after the camera came to rest */
export const STILL_AFTER_MS = 200;
/** a camera move counts as interaction (sampled into the tiers) up to this long after the last pointer / wheel input */
export const INPUT_WINDOW_MS = 1200;
/** OrbitControls damping per 60 Hz frame; applied per real elapsed time (see dampingFor) */
export const DAMPING_60HZ = 0.12;
/** OrbitControls' damping is per update() call; scaled to the frame's real duration, a slow frame rate settles in the
 * same wall-clock time as 60 fps (at 10 fps a 0.05 factor left the camera drifting for 7 s) */
export function dampingFor(dtMs: number, base = DAMPING_60HZ): number { return 1 - (1 - base) ** (Math.min(250, Math.max(1, dtMs)) / (1000 / 60)); }
/** on-screen motion (pixels) between two camera poses: the larger of the eye and target displacement, as an angle
 * at the orbit distance, × pixels per radian of the vertical field of view */
export function screenMotionPx(dPos: number, dTarget: number, dist: number, fovDeg: number, heightPx: number): number {
  return (Math.max(dPos, dTarget) / Math.max(1e-6, dist)) * (heightPx / ((fovDeg * Math.PI) / 180));
}
/** v3: earlier keys were learned from frames that weren't interaction; they're cleared on load */
const AA_KEY = 'maker-cad.view.aa.v3', AA_MIN_FRAMES = 60;
/** MSAA for a new WebGL context: off with ?aa=0, or when the governor found this machine slow (persisted) */
export function msaaWanted(): boolean {
  try {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('aa') : null;
    if (q !== null) return q !== '0';
    return globalThis.localStorage?.getItem(AA_KEY) !== '0';
  } catch { return true; }
}
/** arc segments of the rounded box edge (3: the highlight reads as a smooth band, not two facets) */
export const BEVEL_SEGMENTS = 3;
/** methods that change what's drawn: calling one asks for a frame */
const KICKERS = ['setSolids', 'setKernelBodies', 'setAssembly', 'setPickMode', 'setSection', 'setInspectOverlay', 'setInsetProvider', 'refreshInsets', 'setView', 'setNavMode', 'orbitBy', 'setParts', 'setImportLooks', 'refreshLooks', 'applyPartSelection', 'clearSelection', 'setChairVisible', 'setChair', 'rebuildChair', 'setDisplayMode', 'setEnvironment', 'setAmbientOcclusion', 'setAppearanceResolver', 'restyle', 'applySelection', 'resize', 'setMirrorMetals', 'fit', 'frame', 'frameParts', 'frameKernel', 'stepView'];
/**
 * Adaptive quality for motion frames. A frame's real cost is the rAF gap after it (CPU submit + the GPU sync it caused +
 * present; render() alone only measures the submit). Only interaction is sampled: camera motion driven by the pointer /
 * wheel (and its damping tail), never builds, resizes, shader compiles, programmatic moves (framing, view presets) or
 * still frames. Stepping is deliberate: a tier needs MIN_SAMPLES frames before a decision, steps are COOLDOWN_MS apart,
 * and the governor won't step down to a tier it measured as not clearly cheaper (> 75 % of the current cost), nor
 * further down after a step that saved less than 25 % (resolution isn't the bottleneck then).
 * ?quality=N pins tier N.
 */
export class QualityGovernor {
  static readonly SLOW_MS = 50; static readonly FAST_MS = 20; static readonly MIN_SAMPLES = 4; static readonly COOLDOWN_MS = 600;
  /** a lower tier must cost at most this fraction of the current one to be worth stepping to (25 % cheaper) */
  static readonly CHEAPER = 0.75;
  tier = 0; applied = 0; forced: number | null = null;
  /** interactive (camera-moving) frames sampled so far */
  interactive = 0;
  kicked = true; refined = true; lastMove = 0; lastFrame = 0; renderedLast = false; movingLast = false; taintLast = false; appliedOnce = false;
  /** what the last rendered frame was (overlay) */
  nowState: 'moving' | 'still' | 'idle' = 'idle';
  /** cost of the full-resolution anti-aliased still frame (not used to pick tiers) */
  stillCost: number | undefined;
  /** tiers learned in the first 2 s after a load (imports, first shader compiles) aren't remembered */
  readonly born = typeof performance !== 'undefined' ? performance.now() : 0;
  cost: (number | undefined)[] = QUALITY_TIERS.map(() => undefined);
  /** samples at the current tier since it was entered */
  private run: number[] = [];
  private fastSince = 0; private changedAt = -1e9; steps: string[] = [];
  /** why the governor didn't step down (overlay) */
  hold = '';
  constructor() {
    // every load starts at tier 0 and adapts within a few interactive frames: a remembered downgrade was poisoned more than
    // once by frames that weren't interaction (imports, still frames), so no tier is persisted. Old keys are cleared.
    try { for (const k of ['maker-cad.view.tier', 'maker-cad.view.tier.v2', 'maker-cad.view.aa', 'maker-cad.view.aa.v2']) globalThis.localStorage?.removeItem(k); } catch { /* no storage */ }
  }
  measure(t: number, ms: number, moving: boolean, now = performance.now()): void {
    if (!(ms > 0) || ms > 20000) return;
    if (t < 0) { this.stillCost = this.stillCost === undefined ? ms : this.stillCost * 0.6 + ms * 0.4; return; }
    if (!moving) return; // still / idle / kicked / programmatic frames never feed the tiers
    this.interactive++;
    const c = this.cost[t];
    this.cost[t] = c === undefined ? ms : c * 0.6 + ms * 0.4;
    if (this.forced !== null || t !== this.tier) return;
    this.run.push(ms); if (this.run.length > 8) this.run.shift();
    const G = QualityGovernor, n = this.run.length;
    if (n < G.MIN_SAMPLES || now - this.changedAt < G.COOLDOWN_MS) return;
    const recent = this.run.slice(-G.MIN_SAMPLES), med = [...recent].sort((x, y) => x - y)[Math.floor(recent.length / 2)];
    if (med > G.SLOW_MS) {
      this.fastSince = 0;
      if (this.tier >= QUALITY_TIERS.length - 1) { this.hold = 'lowest tier'; return; }
      const below = this.cost[this.tier + 1], above = this.cost[this.tier - 1];
      if (below !== undefined && below > med * G.CHEAPER) { this.hold = `T${this.tier + 1} not clearly cheaper (${below.toFixed(0)} vs ${med.toFixed(0)} ms)`; return; }
      // the last step down saved < 25 %: resolution isn't what's slow (CPU / draw calls / GPU sync), going lower only blurs
      if (this.tier > 0 && above !== undefined && med > above * G.CHEAPER) { this.hold = `T${this.tier} ${med.toFixed(0)} ms vs T${this.tier - 1} ${above.toFixed(0)} ms: lower resolution isn't helping`; return; }
      this.hold = ''; this.step(+1, med, now);
    } else if (med < G.FAST_MS) {
      this.fastSince ||= now;
      const above = this.cost[this.tier - 1];
      // a tier above that measured slow is retried only after 5 s of fast frames
      if (this.tier > 0 && now - this.fastSince > 1000 && (!(above !== undefined && above > G.SLOW_MS) || now - this.fastSince > 5000)) this.step(-1, med, now);
    } else this.fastSince = 0;
  }
  private step(d: number, ms: number, now: number): void {
    this.tier += d; this.fastSince = 0; this.changedAt = now; this.run = [];
    this.steps = [...this.steps.slice(-3), `${d > 0 ? '↓' : '↑'}${this.tier} (${ms.toFixed(0)} ms)`];
    // MSAA can't change on a live context. The only thing remembered: after ≥ AA_MIN_FRAMES interactive frames still at
    // tier ≥ 2 (a genuinely slow machine), the next context is made without MSAA (still frames keep their 4× target);
    // back at tier 0 it returns. Never in the first 2 s after a load.
    if (now - this.born < 2000) return;
    try {
      if (this.tier >= 2 && this.interactive >= AA_MIN_FRAMES) globalThis.localStorage?.setItem(AA_KEY, '0');
      else if (this.tier === 0) globalThis.localStorage?.removeItem(AA_KEY);
    } catch { /* no storage */ }
  }
  motionTier(): number { return this.forced ?? this.tier; }
  msaa = true;
  /** one line: what's on screen now and the tier motion would use */
  summary(): string {
    const now = this.nowState === 'moving' ? `moving at tier ${this.applied}` : this.nowState === 'still' ? 'at rest: still frame (full res, full looks, AA)' : 'idle';
    return `quality: now ${now} · motion tier ${this.motionTier()}${this.forced !== null ? ' (pinned by ?quality)' : ''}`;
  }
  text(): string {
    const ms = this.cost.map((c, i) => (c === undefined ? null : `T${i} ${c.toFixed(0)}`)).filter(Boolean).join(' · ');
    return `${this.summary()} (${QUALITY_TIERS[this.motionTier()].label}) · still frame: full res + ${this.msaa ? 'MSAA (canvas)' : '4× MSAA target'}${this.stillCost !== undefined ? ` ${this.stillCost.toFixed(0)} ms` : ''} · motion frame cost ms ${ms || '—'} (pointer-driven frames only)${this.steps.length ? ` · steps ${this.steps.join(', ')}` : ''}${this.hold ? ` · holding: ${this.hold}` : ''}`;
  }
}
interface LoafEntry { startTime: number; duration: number; renderStart: number; styleAndLayoutStart: number; scripts?: { duration: number; invoker?: string; invokerType?: string; sourceURL?: string; sourceFunctionName?: string; sourceCharPosition?: number }[] }
/** a solid whose oriented box, holding the eye, makes a trimmed part draw its whole box */
type Cover = { inBox: (w: THREE.Vector3, margin?: number) => boolean };
function boxCover(p: PartDef): Cover {
  const d = (p as Extract<PartDef, { kind: 'box' }>).dimensions, inv = partMatrix(p).invert(), l = new THREE.Vector3();
  return { inBox: (w, margin = 0) => { l.copy(w).applyMatrix4(inv); return Math.abs(l.x) <= d.width / 2 + margin && Math.abs(l.y) <= d.height / 2 + margin && Math.abs(l.z) <= d.depth / 2 + margin; } };
}
/** a BoxGeometry with only the faces `mask` keeps (+x −x +y −y +z −z, '1' = kept): its index trimmed to those groups;
 * the vertices (and so the bounding box) stay the whole box's */
function boxFaces(box: THREE.BufferGeometry, mask: string): THREE.BufferGeometry {
  const idx = box.getIndex();
  if (!idx || box.groups.length !== 6) return box;
  const g = box.clone(), keep: number[] = [];
  for (const gr of box.groups) if (mask[gr.materialIndex ?? 0] === '1') for (let i = gr.start; i < gr.start + gr.count; i++) keep.push(idx.getX(i));
  g.setIndex(keep); g.clearGroups(); g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}
/** a host's local geometry with its inlay pockets cut (CSG), flat-shaded */
/** generic looks round-over (bevelRadius): by default capped at the dimensional tolerance (Gauge: edge profiles ±0.5 mm of
 * the JSON, which declares none on these parts); ?bevel=look restores the visual 4 mm / 20 mm (upholstery) round-overs */
export const LOOK_BEVELS = typeof location !== 'undefined' && /[?&]bevel=look\b/.test(location.search);
const lookBevel = (r: number) => (LOOK_BEVELS ? r : 0);
export const defaultAppearance: AppearanceResolver = (m) => (m.kind === 'chair' && m.part ? appearanceForPart(m.part as never) : DEFAULT_APPEARANCE);

export class ExtrudeView {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private sketchRoot: THREE.Group;
  private chairRoot: THREE.Group;
  private partsRoot: THREE.Group;
  private kernelRoot: THREE.Group;
  private asmRoot: THREE.Group;
  private sectionRoot = new THREE.Group();
  private inspectRoot = new THREE.Group();
  private pickFn: ((p: Pick | null) => void) | null = null;
  private pickFilter: PickOpts['filter'] = 'any';
  private cameraCb: ((q: THREE.Quaternion) => void) | null = null;
  private tween: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; up: THREE.Vector3; t: number } | null = null;
  private partMeshes = new Map<string, THREE.Mesh>();
  /** imported parts render with the appearance library's PBR looks in every display mode (fallback: flat colours) */
  private looksOn = true;
  private liteOn = false;
  /** one geometry (+ edge lines) per distinct part shape: dozens of identical slats share a single buffer */
  private partGeo = new Map<string, { g: THREE.BufferGeometry; edges: THREE.BufferGeometry }>();
  private partLineMat = new THREE.LineBasicMaterial({ color: 0x2a2018, transparent: true, opacity: 0.55 });
  private selMats = new Map<THREE.Material, THREE.Material>();
  private flatMats = new Map<string, THREE.MeshStandardMaterial>();
  private partIndex = new Map<string, number>();
  private partLook = new Map<string, string>();
  private partsLast: { parts: PartDef[]; piece: PieceState | null | undefined } | null = null;
  /** highlighted copies of selected instanced parts */
  private selRoot = new THREE.Group();
  private partsKey = '';
  private partSel = new Set<string>();
  private partPick: ((id: string | null, shift: boolean) => void) | null = null;
  private chairMeshes = new Map<string, THREE.Mesh>();
  private chairKey = '';
  private selectedId: string | null = null;
  private pickHandler: ((part: PosedPart | null) => void) | null = null;
  private oakMap: THREE.CanvasTexture;
  private darkMap: THREE.CanvasTexture;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private downX = 0;
  /** pointer / wheel input (interaction sampling) and the camera at the previous tick (settle detection) */
  private dragging = false; private inputAt = -1e9; private prevTick = 0; private viewH = 1;
  private prevPos = new THREE.Vector3(NaN, 0, 0); private prevTgt = new THREE.Vector3(); private projLast = '';
  /** clearcoat / sheen on plain looks right now (false at the trimmed motion tiers) */
  private lobesOn = true;
  /** pre-compiled lobe variants (full and trimmed) of each lobed look, never drawn: they keep both programs alive */
  private keepers = new Map<string, THREE.Mesh[]>(); private keeperScene = new THREE.Scene();
  private downY = 0;
  private raf = 0;
  private offTex: () => void = () => {};
  private disposed = false;
  private grid: THREE.GridHelper;
  private rig: RealisticRig;
  /** WebGL version + UNMASKED_RENDERER (WEBGL_debug_renderer_info) */
  glInfo = { version: '', renderer: '' };
  private software = false;
  private debugEl: HTMLElement | null = null;
  private fps = { n: 0, t0: 0, value: 0, lastDebug: 0 };
  private lastRender = { t: 0, cam: '' };
  /** adaptive quality (see QualityGovernor) */
  private q = new QualityGovernor();
  private basePixelRatio = 1;
  private resizeTimer: ReturnType<typeof setTimeout> | undefined;
  /** set by anything that makes the next frame unrepresentative (geometry build, resize, new shaders): not sampled */
  private taint = 0;
  /** anti-aliased full-resolution still frame when the context has no MSAA: scene → 4× MSAA target → OutputPass */
  private aa: { composer: EffectComposer; key: string } | null = null;
  private still = false;
  private debugDirty = false;
  private mirror = false;
  private loaf = { supported: false, n: 0, max: 0, script: 0, raf: 0, layout: 0, rest: 0, total: 0, dialog: 0, worst: { ms: 0, script: '', at: 0 }, top: new Map<string, number>(), shown: '' };
  /** ?debug=view profiling: per-second counters and the last second's frame phases (ms) */
  /** the longest task since load (longtask API: also tasks with no frame, which LoAF never reports) */
  private longWorst = { ms: 0, at: 0, end: 0, from: '' };
  private perf = { setParts: 0, builds: 0, resizes: 0, frames: 0, js: 0, render: 0, gap: 0, gapMax: 0, last: 0, programs: 0, recompiles: 0, long: 0, longMax: 0, shown: '' };
  private mode: DisplayMode = 'shaded';
  private styleDirty = false;
  private resolver: AppearanceResolver = defaultAppearance;

  constructor(host: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'view3d-canvas';
    host.appendChild(this.canvas);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: msaaWanted(), // MSAA is fixed when the context is made: the governor turns it off for the next load
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x14171b, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    // 5 … 8000 is only the start-up range: syncClip() sets near / far from the scene bounds before every render
    this.camera = new THREE.PerspectiveCamera(40, 1, 5, 8000);
    this.camera.position.set(1280, 860, 1560);

    // orthographic mode on the same camera (Gauge's front / side / top presets): the projection becomes orthographic with
    // the half-height the perspective view has at the target (distance · tan(fov/2)) ÷ zoom; the camera then reports
    // isOrthographicCamera so the raycaster (picking, measure), OrbitControls (wheel → zoom) and the shaders' view
    // direction treat it as one
    { const cam = this.camera, base = cam.updateProjectionMatrix.bind(cam), o = cam as unknown as { left: number; right: number; top: number; bottom: number };
      cam.updateProjectionMatrix = () => {
        if (!this.orthoOn) { base(); return; }
        const dist = this.controls ? cam.position.distanceTo(this.controls.target) : cam.position.length();
        const h0 = 2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2), w0 = h0 * cam.aspect;
        o.top = h0 / 2; o.bottom = -h0 / 2; o.left = -w0 / 2; o.right = w0 / 2;
        let height = h0 / cam.zoom, width = w0 / cam.zoom, left = -width / 2, top = height / 2;
        const v = cam.view;
        if (v && v.enabled) { left += (v.offsetX * width) / v.fullWidth; top -= (v.offsetY * height) / v.fullHeight; width *= v.width / v.fullWidth; height *= v.height / v.fullHeight; }
        cam.projectionMatrix.makeOrthographic(left, left + width, top, top - height, cam.near, cam.far);
        cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      };
    }
    // near / far follow the scene bounds and the camera before every render of this scene (clipPlanes.ts)
    this.scene.onBeforeRender = (_r, _s, cam) => { if (cam === this.camera) { this.syncTrims(); this.syncClip(); } };
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.zoomToCursor = true; // scroll-zoom toward the point under the cursor, not the view centre
    this.controls.target.set(0, 430, 40);

    addLights(this.scene); // see viewLights.ts: lit from below too, so a bottom view isn't black

    this.grid = makeGrid();
    this.scene.add(this.grid);
    this.rig = new RealisticRig(this.renderer, this.scene, this.camera);
    const caps = this.renderer.capabilities;
    this.looksOn = caps.isWebGL2 && caps.maxTextureSize >= 2048 && !/[?&]looks=flat\b/.test(typeof location === 'undefined' ? '' : location.search);
    // which WebGL this is (also on the ?debug=view overlay); a CPU implementation gets cheaper settings
    this.glInfo = readGlInfo(this.renderer);
    this.software = isSoftwareRenderer(this.glInfo.renderer);
    if (this.software) this.renderer.setPixelRatio(1); // every pixel is CPU work: no HiDPI supersampling
    console.log(`[maker-cad] view renderer: ${this.glInfo.version} · ${this.glInfo.renderer}${this.software ? ' (software: pixel ratio 1)' : ''} · looks ${this.looksOn ? 'on' : `off (${!caps.isWebGL2 ? 'no WebGL2' : caps.maxTextureSize < 2048 ? `max texture ${caps.maxTextureSize}` : '?looks=flat'})`}`);
    if (typeof location !== 'undefined' && /[?&]debug=view\b/.test(location.search)) {
      this.debugEl = makeDebugOverlay(host);
      // main-thread work outside this loop (other panels, layout) shows up as long tasks
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { const d = e.duration - dialogOverlap(e.startTime, e.startTime + e.duration); if (d < 50) continue; this.perf.long++; this.perf.longMax = Math.max(this.perf.longMax, d); if (d > this.longWorst.ms) this.longWorst = { ms: d, at: e.startTime, end: e.startTime + e.duration, from: e.name }; } }).observe({ type: 'longtask', buffered: false }); } catch { /* not supported */ }
      // long animation frames (Chrome 123+): where the time of a slow frame went — scripts (with attribution), our rAF
      // callbacks, style + layout, and the rest (paint / commit / waiting for the GPU process to present)
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) this.loafAdd(e as unknown as LoafEntry); }).observe({ type: 'long-animation-frame', buffered: false }); this.loaf.supported = true; } catch { /* not supported */ }
      this.debugEl.addEventListener('change', (e) => { const t = e.target as HTMLInputElement; if (t.dataset.toggle === 'mirror') this.setMirrorMetals(t.checked); });
    }

    this.sketchRoot = new THREE.Group();
    this.chairRoot = new THREE.Group();
    this.scene.add(this.sketchRoot);
    this.scene.add(this.chairRoot);
    this.partsRoot = new THREE.Group();
    this.scene.add(this.partsRoot, this.selRoot);
    // B-rep bodies come in kernel coordinates (sketch XY, +Z up); the scene is Y-up with sketch +Y → −Z.
    this.kernelRoot = new THREE.Group();
    this.kernelRoot.name = 'kernel';
    kernelRootTransform(this.kernelRoot);
    this.asmRoot = new THREE.Group();
    this.asmRoot.name = 'assembly';
    kernelRootTransform(this.asmRoot);
    this.scene.add(this.asmRoot);
    this.scene.add(this.kernelRoot);
    kernelRootTransform(this.sectionRoot); this.sectionRoot.name = 'section';
    kernelRootTransform(this.inspectRoot); this.inspectRoot.name = 'inspect';
    this.scene.add(this.sectionRoot, this.inspectRoot);

    this.oakMap = stripeTexture('#c4a36a', '#8a5a32', '#e4c48a');
    this.darkMap = stripeTexture('#6b4428', '#3e2616', '#8a5a34');

    this.canvas.addEventListener('pointerdown', (e) => {
      this.downX = e.clientX;
      this.downY = e.clientY;
    });
    this.canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));

    // layout settling (a panel opening, the hint line wrapping) fires several observer callbacks in a row: resize once
    // it has been still for 120 ms rather than reallocating the drawing buffer each time
    const later = () => { clearTimeout(this.resizeTimer); this.resizeTimer = setTimeout(() => this.resize(), 120); };
    if (perfOff('observer')) window.addEventListener('resize', later);
    else { const ro = new ResizeObserver(later); ro.observe(host); }
    this.resize();
    this.basePixelRatio = this.renderer.getPixelRatio();
    this.q.msaa = !!this.renderer.getContext().getContextAttributes()?.antialias;
    this.rig.setMsaaTargets(!this.q.msaa); // realistic mode's composer: multisampled targets when the canvas has none
    // anything that changes what's drawn asks for a frame (render on demand)
    for (const k of KICKERS) { const self = this as unknown as Record<string, (...a: unknown[]) => unknown>; const f = self[k]; if (typeof f === 'function') self[k] = (...a: unknown[]) => { this.q.kicked = true; return f.apply(this, a); }; }
    // (no kick on the controls' 'change': a damping tail fires it every tick; camera motion is measured in the loop)
    for (const ev of ['pointerdown', 'pointerup', 'wheel']) this.canvas.addEventListener(ev, () => { this.q.kicked = true; }, { passive: true });
    // interaction (for sampling): a drag, a wheel turn, and the damping tail shortly after
    this.canvas.addEventListener('pointerdown', () => { this.dragging = true; this.inputAt = performance.now(); }, { passive: true });
    this.canvas.addEventListener('pointermove', (e) => { if (e.buttons) this.inputAt = performance.now(); }, { passive: true });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) this.canvas.addEventListener(ev, () => { this.dragging = false; this.inputAt = performance.now(); }, { passive: true });
    this.canvas.addEventListener('wheel', () => { this.inputAt = performance.now(); }, { passive: true });
    this.canvas.addEventListener('keydown', () => { this.inputAt = performance.now(); });
    // textures built off the main thread arrive later: draw them
    this.offTex = onTexturesReady(() => { this.q.kicked = true; });
    const forced = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('quality') : null;
    if (forced !== null && QUALITY_TIERS[+forced]) this.q.forced = +forced;
    this.raf = requestAnimationFrame(this.loop);
  }

  setPickHandler(fn: (part: PosedPart | null) => void): void {
    this.pickHandler = fn;
  }

  /** Render sketch solids; with evaluated bodies (holes + cuts applied) when the CSG engine is ready. */
  setSolids(solids: Solid[], bodies?: Body[] | null): void {
    while (this.sketchRoot.children.length) {
      const child = this.sketchRoot.children[0];
      this.sketchRoot.remove(child);
      disposeObject(child);
    }
    this.styleDirty = true;
    if (bodies) {
      for (const b of bodies) this.sketchRoot.add(makeMesh(bodyGeometry(b), b.solid.kind === 'box' ? 0x6b8f71 : 0x6a8499));
      return;
    }
    for (const s of solids) {
      if (s.op === 'cut') continue;
      const mesh = makeSolidMesh(s);
      mesh.position.copy(solidPosition(s));
      this.sketchRoot.add(mesh);
    }
  }

  /** Timeline bodies from the B-rep kernel (real fillets, holes, revolves); cosmetic threads drawn dashed. */
  setKernelBodies(out: KernelOut | null): void { fillKernelGroup(this.kernelRoot, out); this.styleDirty = true; }
  /** Assembly instances (posed copies of component bodies); clashing instances drawn red. */
  setAssembly(out: KernelOut | null, inst: { id: string; name: string; body: string }[], poses: Map<string, THREE.Matrix4>, clashing: Set<string>): void { fillAssemblyGroup(this.asmRoot, out, inst, poses, clashing); this.styleDirty = true; }
  /** World box of the timeline bodies (null when none). */
  kernelBounds(): THREE.Box3 | null { const a = kernelBox(this.kernelRoot), b = kernelBox(this.asmRoot); return a && b ? a.union(b) : (a ?? b); }

  /** Measure: clicks pick a vertex / edge / face of the bodies on screen (null = empty space). Pass null to stop. */
  setPickMode(fn: ((p: Pick | null) => void) | null, filter: PickOpts['filter'] = 'any'): void { this.pickFn = fn; this.pickFilter = filter; this.canvas.style.cursor = fn ? 'crosshair' : ''; }
  /** Section view: the cut (capped) bodies replace the normal ones while active. */
  setSection(meshes: SectionMesh[] | null, plane: SectionPlane | null, box: number[] | null): void {
    fillSectionGroup(this.sectionRoot, meshes, plane, box);
    this.kernelRoot.visible = this.asmRoot.visible = !meshes;
  }
  setInspectOverlay(o: InspectOverlay): void {
    const b = this.kernelBounds();
    fillOverlayGroup(this.inspectRoot, o, b ? b.getSize(new THREE.Vector3()).length() : 200);
  }

  /** the clip planes last applied (window.__makerCadClip for snaps / Gauge) */
  clip = { near: 5, far: 8000, nearest: Infinity, inside: 0 };
  /** part edge segments left out of the last build because they lie inside another part's solid (buriedEdges.ts) */
  buriedEdges = 0;
  /** trimmed parts (biased inlays, inner parts): their whole box while the eye is inside a covering solid's oriented box
   * (grown by 1 mm), where the left-out faces could be seen (Gauge r18f: holes with the eye in the dining-chair rail at
   * graze, the lounge at d 120); else the trimmed faces */
  private syncTrims(): void {
    if (!this.trims.length) return;
    const e = this.camera.getWorldPosition(this.trimV).applyMatrix4(this.partsRoot.matrixWorld.clone().invert());
    let key = '';
    for (const t of this.trims) { const inside = t.covers.some((c) => c.inBox(e, 1)); key += inside ? '1' : '0'; const g = inside ? t.full : t.trim; if (t.mesh.geometry !== g) t.mesh.geometry = g; }
    this.trimEye = key;
  }
  private trims: { mesh: THREE.Mesh; trim: THREE.BufferGeometry; full: THREE.BufferGeometry; covers: Cover[] }[] = [];
  private trimV = new THREE.Vector3();
  /** which trimmed meshes draw their whole box at the last frame ('1' each, in build order) */
  trimEye = '';
  private syncClip(): void {
    // sceneClip.ts: oriented part boxes, the exact surface distance of a part the eye is inside, the grid
    const c = sceneClip({ roots: this.clipRoots(), grid: this.grid, camera: this.camera, target: this.controls?.target, ortho: this.orthoOn });
    const cam = this.camera, { near, far } = c;
    if (Math.abs(near - cam.near) > 1e-6 * far || Math.abs(far - cam.far) > 1e-6 * far) { cam.near = near; cam.far = far; cam.updateProjectionMatrix(); }
    this.clip = { near, far, nearest: c.nearest, inside: c.inside };
  }
  private clipRoots(): THREE.Object3D[] { return [this.kernelRoot, this.asmRoot, this.sectionRoot, this.sketchRoot, this.partsRoot, this.chairRoot]; }
  private sceneBox(): THREE.Box3 {
    const box = new THREE.Box3();
    for (const root of [this.kernelRoot, this.asmRoot, this.sectionRoot, this.sketchRoot, this.partsRoot, this.chairRoot]) if (root.visible && root.children.length) box.expandByObject(root);
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 100, 0), new THREE.Vector3(400, 200, 400));
    return box;
  }
  private insets: Insets = NO_INSETS;
  private insetProvider: (() => Insets) | null = null;
  /** Panels covering the pane: framing (Fit, presets, first body) uses only the free area, and the camera axis is
   * moved to its centre so the model isn't hidden behind them. */
  setInsetProvider(fn: () => Insets): void { this.insetProvider = fn; this.refreshInsets(); }
  refreshInsets(): void {
    this.insets = this.insetProvider?.() ?? NO_INSETS;
    const w = Math.max(1, this.canvas.parentElement?.clientWidth ?? 1), h = Math.max(1, this.canvas.parentElement?.clientHeight ?? 1);
    const f = insetFrame(w, h, this.insets, this.camera.fov);
    if (f.offX || f.offY) this.camera.setViewOffset(w, h, f.offX, f.offY, w, h); else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }
  get currentInsets(): Insets { return this.insets; }
  private flyTo(box: THREE.Box3, dir: THREE.Vector3, margin = 1.1): void {
    if (this.orthoOn) { this.orthoView(dir); return; } // ortho: fit tightly along the same direction, no tween
    this.refreshInsets();
    const w = Math.max(1, this.canvas.parentElement?.clientWidth ?? 1), h = Math.max(1, this.canvas.parentElement?.clientHeight ?? 1);
    const f = insetFrame(w, h, this.insets, this.camera.fov);
    const pose = framePose(box, dir, f.fov, f.aspect, margin);
    this.tween = { from: this.camera.position.clone(), to: pose.position, tFrom: this.controls.target.clone(), tTo: pose.target, up: new THREE.Vector3(0, 1, 0), t: 0 };
  }
  /** View presets: camera flies to look at the scene from a standard direction (in ortho mode: jumps, fitted tightly). */
  setView(name: ViewName): void { if (this.orthoOn) { this.orthoView(name); return; } this.flyTo(this.sceneBox(), new THREE.Vector3(...VIEW_DIRS[name])); }
  private orthoOn = false;
  get ortho(): boolean { return this.orthoOn; }
  /** orthographic projection on / off (keeps the view: the perspective distance takes over the ortho zoom and back) */
  setOrtho(on: boolean): void {
    if (on === this.orthoOn) return;
    const cam = this.camera as THREE.PerspectiveCamera & { isOrthographicCamera?: boolean; isPerspectiveCamera: boolean };
    if (!on && cam.zoom !== 1) { const off = cam.position.clone().sub(this.controls.target).divideScalar(cam.zoom); cam.position.copy(this.controls.target).add(off); cam.zoom = 1; }
    this.orthoOn = on; cam.isOrthographicCamera = on; cam.isPerspectiveCamera = !on;
    this.controls.minZoom = 0.02; this.controls.maxZoom = 200;
    cam.updateProjectionMatrix(); this.q.kicked = true; this.taint = performance.now();
  }
  /** orthographic preset fitted to the model's box as seen along the axis (front: X × Y, side (right): Z × Y, top: X × Z) */
  orthoView(name: ViewName | THREE.Vector3, margin = 1.06): void {
    const parts = this.partsLast?.parts ?? [];
    const box = parts.length ? partsBox(parts) : this.sceneBox();
    if (box.isEmpty()) return;
    this.setOrtho(true); this.tween = null; this.refreshInsets();
    const w = Math.max(1, this.canvas.parentElement?.clientWidth ?? 1), h = Math.max(1, this.canvas.parentElement?.clientHeight ?? 1);
    const f = insetFrame(w, h, this.insets, this.camera.fov);
    const dir = (typeof name === 'string' ? new THREE.Vector3(...VIEW_DIRS[name]) : name.clone()).normalize(), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const ax = Math.abs(dir.x) > 0.5 ? 'x' : Math.abs(dir.y) > 0.5 ? 'y' : Math.abs(dir.z) > 0.5 ? 'z' : null;
    const [ew, eh] = ax === 'x' ? [size.z, size.y] : ax === 'y' ? [size.x, size.z] : ax === 'z' ? [size.x, size.y] : [size.length(), size.length()];
    const half = Math.max(eh / 2, ew / 2 / f.aspect) * margin; // half-height of the free area
    const D = size.length() + 200, cam = this.camera;
    this.controls.target.copy(c); cam.position.copy(c).addScaledVector(dir, D);
    // projection half-height (full pane) = D·tan(fov/2)/zoom; the free area is fov' of it
    cam.zoom = (D * Math.tan(THREE.MathUtils.degToRad(f.fov) / 2)) / half;
    cam.updateProjectionMatrix(); this.controls.update(); this.q.kicked = true; this.taint = performance.now();
  }
  /** Zoom to fit everything, keeping the current viewing direction. */
  fit(): void { this.flyTo(this.sceneBox(), this.camera.position.clone().sub(this.controls.target)); }
  /** Frame just the timeline bodies (used when they first appear), keeping the current direction. */
  frameKernel(): void { const b = this.kernelBounds(); if (b) this.flyTo(b, this.camera.position.clone().sub(this.controls.target), FIRST_BODY_MARGIN); }
  /** ViewCube arrows: turn 90° to the adjacent face. */
  stepView(step: 'left' | 'right' | 'up' | 'down'): void {
    const off = this.camera.position.clone().sub(this.controls.target);
    const box = new THREE.Box3().setFromCenterAndSize(this.controls.target, new THREE.Vector3(1, 1, 1));
    const pose = this.sceneBox();
    this.flyTo(pose.isEmpty() ? box : pose, rotateStep(off, step));
  }
  /** Left-drag behaviour: orbit (default), pan or zoom. Wheel always zooms, right-drag pans, middle zooms. */
  setNavMode(mode: 'orbit' | 'pan' | 'zoom'): void {
    this.controls.mouseButtons.LEFT = mode === 'orbit' ? THREE.MOUSE.ROTATE : mode === 'pan' ? THREE.MOUSE.PAN : THREE.MOUSE.DOLLY;
  }
  /** Called every frame with the camera orientation (drives the ViewCube). */
  onCamera(fn: (q: THREE.Quaternion) => void): void { this.cameraCb = fn; }
  /** Rotate the view by a ViewCube drag (radians around the target). */
  orbitBy(dx: number, dy: number): void {
    const off = this.camera.position.clone().sub(this.controls.target);
    const sph = new THREE.Spherical().setFromVector3(off);
    sph.theta -= dx; sph.phi = Math.min(Math.PI - 0.01, Math.max(0.01, sph.phi - dy));
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3().setFromSpherical(sph));
  }

  setPartPickHandler(fn: (id: string | null, shift: boolean) => void): void {
    this.partPick = fn;
  }

  /** Free-standing 3D parts (imported pieces) with their material slot's look (PBR library, see importLooks) or,
   * on the flat fallback, the slot colour; `selected` ids are highlighted. Identical shapes share one geometry;
   * INSTANCE_MIN or more identical parts with the same look (slats, spindles, tenons) draw as one InstancedMesh, and
   * every part's edge lines are merged into one LineSegments, so a piece with hundreds of slats stays a few draw calls. */
  setParts(parts: PartDef[], piece: PieceState | null | undefined, selected: string[] = []): void {
    phase('view: set parts', () => this.setPartsNow(parts, piece, selected));
  }
  private setPartsNow(parts: PartDef[], piece: PieceState | null | undefined, selected: string[]): void {
    this.perf.setParts++;
    // the document calls this on every change (typing in a panel, cursor moves, …): same parts, same selection → nothing to do
    const key = JSON.stringify([parts, piece?.materials ?? null, piece?.ext?.materials ?? null, this.looksOn, this.keepBuriedEdges]);
    if (key === this.partsKey && selected.length === this.partSel.size && selected.every((id) => this.partSel.has(id))) { this.partsLast = { parts, piece }; return; }
    this.partSel = new Set(selected);
    this.partsLast = { parts, piece };
    this.debugDirty = true;
    if (key !== this.partsKey) {
      const wasEmpty = !this.partsKey || this.partMeshes.size === 0;
      this.partsKey = key;
      if (!parts.length && wasEmpty) { this.refreshLooks(); return; } // nothing drawn, nothing to draw: no build
      // pockets need the CSG engine: build once when it's up (1.5 s fallback), not once without them and again with
      if (!csgReady() && parts.some((p) => p.ext?.recess?.length)) { this.deferBuild(); return; }
      this.buildParts(parts, piece);
    }
    this.refreshLooks();
    this.styleDirty = true;
  }
  private deferred = false;
  private deferBuild(): void {
    if (this.deferred) return;
    this.deferred = true;
    const go = () => { if (!this.deferred || this.disposed) return; this.deferred = false; const l = this.partsLast; if (l) { this.buildParts(l.parts, l.piece); this.refreshLooks(); this.styleDirty = true; this.q.kicked = true; } };
    onCSGReady(go); setTimeout(go, 1500);
  }
  private buildParts(parts: PartDef[], piece: PieceState | null | undefined): void {
    this.perf.builds++; this.taint = performance.now();
    // compile the new materials' shaders off the frame (KHR_parallel_shader_compile where available)
    if (this.mirror) queueMicrotask(() => this.setMirrorMetals(true));
    queueMicrotask(() => { if (!this.lobesOn) this.applyLobes(false); });
    // the other lobe variants are compiled once the load has settled (idle, ≥ 1.5 s later): compiled at build time they
    // queued ahead of the shaders the first frame needs, and that frame waited for all of them
    this.scheduleWarm();
    this.clearParts();
    const flat = !this.looksOn || parts.length > LOOKS_MAX_PARTS;
    const groups = new Map<string, { gk: string; mat: THREE.Material; look?: string; parts: PartDef[] }>();
    const inlays = flushInlays(parts);
    // hosts with inlay pockets (tcf recess[]) get the pockets cut (needs the CSG engine); their inlays then sit in a real
    // pocket and need no depth bias / nudge. Until the engine is up they draw as before and rebuild once it is.
    const pocketed = new Set<string>();
    if (parts.some((p) => p.ext?.recess?.length || hasDrawnEdges(p))) {
      // an inlay keeps its depth bias unless its pocket really holds it (pocketHoldsInlay: Gauge r18d, Bench's rb1
      // pinstripe pockets sit 6.5 mm off the stripes, which stayed coplanar with the rail face and flickered)
      const byId = new Map(parts.map((p) => [p.id, p]));
      if (csgReady()) for (const p of parts) for (const r of p.ext?.recess ?? []) { pocketed.add(p.id); const a = byId.get(r.inlay); if (a && pocketHoldsInlay(p, a, r)) inlays.delete(r.inlay); }
      else if (!this.csgWait) { this.csgWait = true; onCSGReady(() => { this.csgWait = false; if (this.partsLast) { this.partsKey = ''; this.setParts(this.partsLast.parts, this.partsLast.piece, [...this.partSel]); } }); }
    }
    this.inlayIds = inlays;
    const inner = flat ? new Set<string>() : innerBoxParts(parts, inlays);
    this.innerIds = inner;
    // a biased inlay draws only its faces that can show: the ones buried in an opaque box host are left out, since the
    // slope-scaled bias pulls a face seen edge-on (a stripe's top, inside the rail) past the host's surface (Gauge r18e:
    // a ~2 px bright rim above an unpocketed stripe). buriedInlayFaces decides; the edge lines stay the whole box's.
    const partById = new Map(parts.map((p) => [p.id, p]));
    const hostOpaque = (h: PartDef) => flat || !physicalMaterial(lookForPart(this.resolver({ kind: 'part', id: h.id, name: h.id }), h.kind === 'box' ? h.dimensions : undefined)).transparent;
    const trimOf = (p: PartDef): string => {
      const h = partById.get(inlays.get(p.id) ?? '');
      const f = h && hostOpaque(h) ? buriedInlayFaces(h, p) : null;
      if (f?.some(Boolean) && h) trimCovers.set(p.id, [boxCover(h)]);
      return f?.some(Boolean) ? f.map((b) => (b ? 0 : 1)).join('') : '';
    };
    // an inner part draws only its faces not wholly inside another opaque solid (innerParts.buriedBoxFaces, Gauge r18f:
    // the end blocks' and foot caps' faces on the sleeve's bore still won MSAA samples on SwiftShader at INNER_OFFSET)
    const coverSolids = inner.size ? parts.filter((p) => !inlays.has(p.id) && hostOpaque(p)).map((p) => solidOf(p)).filter((x): x is EdgeSolid => !!x) : [];
    const innerTrimOf = (p: PartDef): string => {
      const r = buriedBoxFaces(p, coverSolids);
      if (!r.faces.some(Boolean)) return '';
      trimCovers.set(p.id, r.covers);
      return r.faces.map((b) => (b ? 0 : 1)).join('');
    };
    const trimCovers = new Map<string, Cover[]>();
    this.inlayFaces = new Map(); this.innerFaces = new Map();
    for (const p of parts) {
      const gk0 = pocketed.has(p.id) ? `${geometryKey(p)}#rec${JSON.stringify(p.ext!.recess!.map((r) => [r.face, r.depth, r.outline]))}` : geometryKey(p);
      let mat: THREE.Material, look: string | undefined;
      if (flat) mat = this.flatMaterial(materialOf(p, piece), p.materialId ?? '');
      else { look = this.resolver({ kind: 'part', id: p.id, name: p.id }); this.partLook.set(p.id, look); look = lookForPart(look, p.kind === 'box' ? p.dimensions : undefined); mat = physicalMaterial(look); }
      if (inlays.has(p.id)) mat = this.inlayMaterial(mat);
      else if (inner.has(p.id)) mat = this.innerMaterial(mat);
      // a part's declared edge profiles (edges[]) are drawn exactly (CSG, parts3d.viewGeometry); the generic looks round-over
      // only where the JSON declares none, and only within the dimensional tolerance unless ?bevel=look (LOOK_BEVELS)
      const bev = !flat && p.kind === 'box' && !pocketed.has(p.id) && !hasDrawnEdges(p) ? lookBevel(bevelRadius(p.dimensions, look ? appearanceById(look).kind : undefined)) : 0;
      const edgeKey = JSON.stringify(p.edges);
      const gk = hasDrawnEdges(p) && csgReady() ? `${gk0}#edges${edgeKey}` : gk0;
      // the faces a biased inlay draws (+x −x +y −y +z −z, 1 = drawn), when some are buried; a rounded inlay draws all
      const trim = bev ? '' : inlays.has(p.id) ? trimOf(p) : inner.has(p.id) ? innerTrimOf(p) : '';
      if (trim) (inlays.has(p.id) ? this.inlayFaces : this.innerFaces).set(p.id, trim);
      const gkT = trim ? `${gk}#faces${trim}` : gk;
      const k = `${gkT}#${flat ? `flat:${p.materialId ?? ''}` : look}${inlays.has(p.id) ? '#inlay' : inner.has(p.id) ? '#inner' : ''}`;
      const g = groups.get(k) ?? { gk: bev ? `${gkT}#bev` : gkT, mat, look, parts: [] };
      g.parts.push(p); groups.set(k, g);
      const gkey = bev ? `${gkT}#bev` : gkT;
      if (!this.partGeo.has(gkey)) {
        // box parts with looks: a small rounded edge (bevelRadius) so edges catch the light; edge lines stay the sharp box's
        // hinted pulls: draw the packet's declared roundover only (1.5 mm); no radius boost (Gauge r99)
        const box = viewGeometry(p, { pockets: pocketed.has(p.id), edges: csgReady() }), seg = bev > 8 ? 6 : BEVEL_SEGMENTS, base = bev && p.kind === 'box' ? new RoundedBoxGeometry(p.dimensions.width, p.dimensions.height, p.dimensions.depth, seg, bev) : box;
        if (!flat) grainUV(base);
        if (!flat) { base.computeBoundingBox(); const sz = base.boundingBox!.getSize(new THREE.Vector3()); const md = Math.max(sz.x, sz.y, sz.z), ce = base.boundingBox!.getCenter(new THREE.Vector3()), kr = [ce.x, ce.y, ce.z, metalParallaxK(md), metalPartRadius(md)], n = base.getAttribute('position').count, a = new Float32Array(n * 3), b = new Float32Array(n * 2); for (let i = 0; i < n; i++) { a.set(kr.slice(0, 3), 3 * i); b.set(kr.slice(3), 2 * i); } base.setAttribute('cuC', new THREE.Float32BufferAttribute(a, 3)); base.setAttribute('cuK', new THREE.Float32BufferAttribute(b, 2)); }
        // a trimmed box: the same vertices and attributes, its index cut to the kept faces (the whole box kept beside it)
        const geom = trim && base === box ? boxFaces(box, trim) : base;
        geom.userData.bevel = base !== box && bev ? { radius: bev, segments: seg } : { radius: 0, ...(trim ? { faces: trim } : {}), why: flat ? 'flat look' : p.kind !== 'box' ? `${p.kind} part` : pocketed.has(p.id) ? 'pocketed host (CSG mesh)' : 'thinner than 3 mm' };
        // upholstery's big round-over: the sharp box's outline would float outside the cushion, so its edge lines are the
        // rounded mesh's own creases (none on the 15° steps of the round-over)
        this.partGeo.set(gkey, { g: geom, edges: new THREE.EdgesGeometry(bev > 8 ? geom : box, 25) });
        // a trimmed part keeps its whole box: for the photoreal export (renderItems; Cycles has no bias, an inlay is nudged
        // out) and for a view with the eye inside a covering solid (syncTrims)
        if (geom !== box && base === box) geom.userData.fullGeometry = box; else if (base !== box) box.dispose();
      }
    }
    const edgePos: number[] = [], v = new THREE.Vector3();
    this.trims = []; this.trimEye = ''; this.edgeOwners = [];
    const solids = [...groups.values()].filter((g) => !g.mat.transparent).flatMap((g) => g.parts.map((p) => solidOf(p)).filter((x): x is EdgeSolid => !!x));
    this.buriedEdges = 0;
    for (const g of groups.values()) {
      const geo = this.partGeo.get(g.gk)!;
      const tag = (m: THREE.Mesh) => { if (flat) m.userData.flatMat = true; else m.userData.lookId = g.look; };
      const covers = g.parts.flatMap((p) => trimCovers.get(p.id) ?? []), full = geo.g.userData.fullGeometry as THREE.BufferGeometry | undefined;
      const trimmed = (m: THREE.Mesh) => { if (full && covers.length) this.trims.push({ mesh: m, trim: geo.g, full, covers }); };
      if (g.parts.length >= INSTANCE_MIN) {
        const im = new THREE.InstancedMesh(geo.g, g.mat, g.parts.length); trimmed(im);
        g.parts.forEach((p, i) => { im.setMatrixAt(i, partMatrix(p)); this.partMeshes.set(p.id, im); this.partIndex.set(p.id, i); });
        im.instanceMatrix.needsUpdate = true;
        im.userData.partIds = g.parts.map((p) => p.id);
        im.userData.matrices = im.instanceMatrix.array.slice();
        im.computeBoundingBox(); im.computeBoundingSphere();
        tag(im); this.partsRoot.add(im);
      } else for (const p of g.parts) {
        const mesh = new THREE.Mesh(geo.g, g.mat); trimmed(mesh);
        mesh.matrixAutoUpdate = false; mesh.matrix.copy(partMatrix(p));
        mesh.userData.partId = p.id; tag(mesh);
        this.partsRoot.add(mesh); this.partMeshes.set(p.id, mesh);
      }
      // edge lines of every part in this group, baked into world space (one draw call for the whole piece); segments
      // buried inside another opaque part's solid are left out (buriedEdges.ts: the rb1 sleeve-corner dots)
      const ep = geo.edges.getAttribute('position');
      for (const p of g.parts) {
        const m4 = partMatrix(p), seg: number[] = [];
        for (let k = 0; k < ep.count; k++) { v.fromBufferAttribute(ep, k).applyMatrix4(m4); seg.push(v.x, v.y, v.z); }
        const r = this.keepBuriedEdges ? { kept: seg, dropped: 0 } : dropBuried(seg, p.id, solids, true); this.buriedEdges += r.dropped;
        for (const x of r.kept) edgePos.push(x);
        for (let k = 0; k < r.kept.length; k += 6) this.edgeOwners.push(p.id);
      }
    }
    if (edgePos.length) {
      const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3));
      const lines = new THREE.LineSegments(eg, this.partLineMat);
      lines.userData.partEdges = true; lines.raycast = () => {}; // edges never take a pick
      this.partsRoot.add(lines);
    }
    this.buildContactShadow(parts);
    // the default view's case shading: the opaque box parts' boxes occlude the wood looks (render/liteAO)
    {
      // case + gap AO — applyExtrudeViewAo owns build + both setters (Gauge r111)
      applyExtrudeViewAo(parts, { inlays, hostOpaque, flat }, { setAoBoxes, setGapBoxes });
    }
  }
  /** Imported-part looks on (default) / off (flat colours); also `?looks=flat`. */
  setImportLooks(on: boolean): void { if (this.looksOn === on) return; this.looksOn = on; this.partsKey = ''; if (this.partsLast) this.setParts(this.partsLast.parts, this.partsLast.piece, [...this.partSel]); }
  get importLooks(): boolean { return this.looksOn; }
  /** Re-resolve each part's look (the Appearance… picker can change one) and apply the selection highlight. */
  private refreshLooks(): void {
    const changed = [...this.partLook].some(([id, look]) => this.resolver({ kind: 'part', id, name: id }) !== look);
    if (changed && this.partsLast) { this.buildParts(this.partsLast.parts, this.partsLast.piece); }
    this.applyPartSelection();
  }
  /** Selected parts: a single mesh swaps to a highlighted copy of its material; an instance is hidden and drawn
   * once more, highlighted, in selRoot (so the rest of its InstancedMesh keeps one draw call). */
  private applyPartSelection(): void {
    while (this.selRoot.children.length) this.selRoot.remove(this.selRoot.children[0]);
    const done = new Set<THREE.Object3D>();
    for (const mesh of this.partMeshes.values()) {
      if (done.has(mesh)) continue; done.add(mesh);
      const im = mesh as THREE.InstancedMesh;
      if (!im.isInstancedMesh) {
        const on = this.partSel.has(mesh.userData.partId);
        const base = (mesh.userData.unselMat as THREE.Material | undefined) ?? (mesh.material as THREE.Material);
        mesh.userData.unselMat = base;
        if (mesh.userData.lookId !== undefined || mesh.userData.flatMat) mesh.material = on ? this.highlighted(base) : base;
        continue;
      }
      const ids = im.userData.partIds as string[], orig = im.userData.matrices as Float32Array;
      let dirty = false;
      ids.forEach((id, i) => {
        const on = this.partSel.has(id), arr = im.instanceMatrix.array as Float32Array;
        const hidden = arr[i * 16 + 15] === 0;
        if (on && !hidden) { arr.fill(0, i * 16, i * 16 + 16); dirty = true; }
        if (!on && hidden) { arr.set(orig.subarray(i * 16, i * 16 + 16), i * 16); dirty = true; }
        if (on) {
          const o = new THREE.Mesh(im.geometry, this.highlighted(im.material as THREE.Material));
          o.matrixAutoUpdate = false; o.matrix.fromArray(orig, i * 16); o.userData.partId = id;
          this.selRoot.add(o);
        }
      });
      if (dirty) im.instanceMatrix.needsUpdate = true;
    }
    if (this.looksOn && this.keepers.size) this.scheduleWarm();
  }
  /** static soft contact shadow under the parts (default view with looks only): see render/contactShadow */
  private contact: THREE.Mesh | null = null;
  private buildContactShadow(parts: PartDef[]): void {
    if (this.contact) { this.scene.remove(this.contact); this.contact.geometry.dispose(); const m = this.contact.material as THREE.MeshBasicMaterial; m.map?.dispose(); m.dispose(); this.contact = null; }
    if (perfOff('contact') || !parts.length) return;
    const cs = contactShadow(parts.map((p) => { const b = partsBox([p]); return { min: b.min.toArray(), max: b.max.toArray() }; }));
    if (!cs) return;
    // PlaneGeometry turned flat (-90° about x) has v = 0 at +z, while row 0 of the shadow is at z0 (−z): flip the rows
    const rows = new Uint8Array(cs.data.length), stride = cs.w * 4;
    for (let j = 0; j < cs.h; j++) rows.set(cs.data.subarray(j * stride, (j + 1) * stride), (cs.h - 1 - j) * stride);
    const tex = new THREE.DataTexture(rows, cs.w, cs.h, THREE.RGBAFormat);
    tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, fog: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(cs.sx, cs.sz), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(cs.x0 + cs.sx / 2, cs.floorY + 0.6, cs.z0 + cs.sz / 2);
    // drawn after the grid (renderOrder 1; the grid's lines are darkened by it too, so the piece sits on the floor)
    mesh.renderOrder = 1; mesh.userData.contactShadow = true; mesh.raycast = () => {};
    mesh.visible = false;
    this.contact = mesh; this.scene.add(mesh);
  }
  private highlighted(m: THREE.Material): THREE.Material {
    let h = this.selMats.get(m);
    if (!h) { const c = m.clone() as THREE.MeshStandardMaterial; c.emissive.setHex(0x3d7fc4); c.emissiveIntensity = m.userData.appearance || (m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial ? 0.45 : 0.55; h = c; this.selMats.set(m, h); }
    return h;
  }
  private metalEnvKey = '';
  /**
   * Metals are lit almost only by the environment, and the default view's room environment is dimmed
   * (LITE_ENV_INTENSITY) so dark woods stay dark; that left copper / brass reading as brown wood. In the default
   * view, metal looks (metalness ≥ 0.5) get the environment as their own envMap at METAL_LITE_ENV, so they keep bright
   * reflections and highlights. Realistic mode is unchanged (scene environment, envMap cleared).
   */
  private metalMats = new Set<THREE.MeshStandardMaterial>();
  /** the studio sphere (centre, radius mm; radius 0: off) metal reflections are projected onto (liteLights.metalStudioSphere) */
  private projectedMats = new WeakSet<THREE.Material>();
  /** per metal material: its specularF90 factor (1 / liteLights.metalWarmEnv while its studio is on) */
  private cuF90 = new WeakMap<THREE.Material, { value: number }>();
  private studioSphere = { value: new THREE.Vector4(0, 0, 0, 0) };
  /** metal looks: reflections looked up where they meet the finite studio sphere, not at infinity, so one flat face
   * grades across its length (shared uniform; only while the material has an envMap) */
  private studioProjected(p: THREE.MeshStandardMaterial): void {
    if (this.projectedMats.has(p)) return; // (a WeakSet: clones copy userData, not onBeforeCompile)
    this.projectedMats.add(p);
    const sphere = this.studioSphere, f90 = { value: 1 };
    this.cuF90.set(p, f90);
    p.onBeforeCompile = (sh) => {
      sh.uniforms.cuStudio = sphere;
      sh.uniforms.cuF90 = f90;
      const decl = '#include <common>\n#ifdef USE_ENVMAP\nvarying vec3 vCuWorld;\nvarying vec3 vCuPart;\nvarying float vCuR;\nvarying float vCuK;\nvarying vec3 vCuC;\n#endif';
      // vCuPart: where this part's reflections are projected from: its own bounding-box centre (cuC), on a sphere sized to the part (cuK.y), for a
      // small part, the studio sphere's centre for a large one (cuK: liteLights.metalParallaxK of its size)
      const part = 'vec4 cuP = vec4( cuC, 1.0 );\n#ifdef USE_INSTANCING\ncuP = instanceMatrix * cuP;\n#endif\nvCuC = ( modelMatrix * cuP ).xyz;\nvCuPart = mix( vCuC, cuStudio.xyz, cuK.x );\nvCuR = cuK.y > 0.0 ? mix( cuK.y, cuStudio.w, cuK.x ) : cuStudio.w;\nvCuK = cuK.x;';
      const vdecl = '#include <common>\n#ifdef USE_ENVMAP\nvarying vec3 vCuWorld;\nvarying vec3 vCuPart;\nvarying float vCuR;\nvarying float vCuK;\nvarying vec3 vCuC;\nuniform vec4 cuStudio;\nattribute vec2 cuK;\nattribute vec3 cuC;\n#endif';
      sh.vertexShader = sh.vertexShader.replace('#include <common>', vdecl).replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n#ifdef USE_ENVMAP\nvCuWorld = worldPosition.xyz;\n${part}\n#endif`);
      // small parts: reflected about the camera's view of the model centre (not each pixel's own view ray), so identical
      // pulls seen at different angles in a perspective view mirror the same part of the studio (Gauge r9)
      const pars = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
        'vec3 reflectVec = reflect( - viewDir, normal );',
        'vec3 reflectVec = reflect( - cuView( viewDir ), normal );').replace(
        'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
        'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );\n\t\t\treflectVec = cuProject( reflectVec );');
      // small parts: the pixel's offset from the part's own centre along the screen's horizontal is folded (|x|), so its
      // left and right ends mirror the same side of the studio: symmetric along its length, mirrored pairs alike (Gauge
      // r11: each pull was dark at its left end). Weight 1 − k / METAL_PARALLAX_MAX: large parts are unchanged
      const fn = `#ifdef USE_ENVMAP\nuniform vec4 cuStudio;\nvec3 cuProject( vec3 r ) {\n\tif ( cuStudio.w <= 0.0 ) return r;\n\tvec3 cuRt = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] ), q = vCuWorld - vCuC;\n\tfloat cuS = dot( q, cuRt );\n\tq += cuRt * ( abs( cuS ) - cuS ) * ( 1.0 - clamp( vCuK / ${METAL_PARALLAX_MAX.toFixed(4)}, 0.0, 1.0 ) );\n\tvec3 o = q + vCuC - vCuPart;\n\tfloat b = dot( o, r ), c = dot( o, o ) - vCuR * vCuR;\n\treturn normalize( o + ( - b + sqrt( max( b * b - c, 0.0 ) ) ) * r );\n}\nvec3 cuView( vec3 v ) {\n\tif ( cuStudio.w <= 0.0 || isOrthographic ) return v;\n\tvec3 cv = normalize( - ( viewMatrix * vec4( cuStudio.xyz, 1.0 ) ).xyz );\n\treturn normalize( mix( cv, v, vCuK ) );\n}\n#endif\n`;
      // warm metals: the grazing white term held where it was while their studio is brighter (liteLights.METAL_WARM_ENV)
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', decl + '\nuniform float cuF90;').replace('#include <envmap_physical_pars_fragment>', fn + pars).replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 *= cuF90;');
    };
    p.customProgramCacheKey = () => 'cu-studio-9';
    p.needsUpdate = true;
  }
  /** the metal studio turns with the camera's yaw (camera-relative, like the key / rim lights): see metalEnvYaw */
  private turnMetalEnv(): void {
    const studio = this.liteOn ? this.rig.metalEnv() : null;
    const d = this.camera.position.clone().sub(this.controls.target), y = metalEnvYaw([d.x, d.y, d.z]);
    for (const m of this.metalMats) { const r = m.envMap === studio ? y : 0; if (m.envMapRotation.y !== r) m.envMapRotation.set(0, r, 0); }
  }
  private syncMetalEnv(): void {
    const env = this.scene.environment;
    if (this.liteOn && env) this.rig.metalEnv();
    const key = `${this.liteOn}|${env?.uuid ?? ''}|${this.partsRoot.children.length}|${this.selRoot.children.length}|${this.partsKey.length}`;
    if (key === this.metalEnvKey) return;
    this.metalEnvKey = key;
    this.metalMats.clear();
    const apply = (m: THREE.Material) => {
      const p = m as THREE.MeshPhysicalMaterial;
      const ap = typeof p.userData.appearance === 'string' ? appearanceById(p.userData.appearance) : null;
      if (p.isMeshStandardMaterial && p.metalness < 0.5 && ap && (ap.kind === 'wood' || ap.vein)) {
        // woods: the same room environment as their own envMap at a lower intensity (scene.environmentIntensity would
        // override a material's envMapIntensity); same program, so no recompile
        const want = this.liteOn && env ? env : null;
        if (p.envMap !== want) { p.envMap = want; p.envMapIntensity = want ? LITE_ENV_INTENSITY * (ap.vein ? STONE_LITE_ENV : WOOD_LITE_ENV) : 1; }
        // dark woods: albedo lifted against the tone map's toe (liteLights.woodToeLift), default view only
        // light veined stones: albedo scaled up (liteLights.stoneLiteGain), default view only
        if (ap.kind === 'wood') withCaseAO(p); // shading inside a case (render/liteAO; aoK is 0 outside the default view)
        if (ap.kind === 'wood' || ap.kind === 'stone') {
          const base = (p.userData.colorBase as THREE.Color | undefined) ?? (p.userData.colorBase = p.color.clone());
          const g = ap.kind === 'stone' && want ? stoneLiteGain(lookMeanLinear(ap)) : 1;
          const lift = !want ? [1, 1, 1] : ap.kind === 'wood' ? woodToeLift(lookMeanLinear(ap)) : [g, g, g];
          p.color.copy(base).multiply(new THREE.Color(lift[0], lift[1], lift[2]));
        }
        return;
      }
      if (!p.isMeshStandardMaterial || p.metalness < 0.5 || p.userData.flatMetal) return;
      this.metalMats.add(p);
      this.studioProjected(p);
      const warm = ap ? metalWarmEnv(ap) : 1;
      const want = this.liteOn && env ? this.rig.metalEnv() : null; // metals: the high-contrast studio (see liteLights.METAL_STUDIO)
      // warm metals with a dark slot hex reflect more (liteLights.metalF0Lift: their F0 is lifted, not the envMap)
      const base = (p.userData.f0Base as THREE.Color | undefined) ?? (p.userData.f0Base = p.color.clone());
      const lift = ap && want ? metalF0Lift(ap) : [1, 1, 1];
      p.color.copy(base).multiply(new THREE.Color(lift[0], lift[1], lift[2]));
      if (p.envMap !== want) { p.envMap = want; p.needsUpdate = true; }
      p.envMapIntensity = want ? METAL_LITE_ENV * warm : 1;
      const f = this.cuF90.get(p); if (f) f.value = want ? 1 / warm : 1;
    };
    for (const root of [this.partsRoot, this.selRoot]) root.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) (Array.isArray(m) ? m : [m]).forEach(apply); });
    aoUniforms.aoK.value = this.liteOn && env && !perfOff('caseao') ? AO_K : 0;
    const box = new THREE.Box3().setFromObject(this.partsRoot);
    if (this.liteOn && env && !box.isEmpty()) this.studioSphere.value.set(...metalStudioSphere(box.min.toArray(), box.max.toArray()));
    else this.studioSphere.value.set(0, 0, 0, 0);
  }
  /** inlay ids → host part (see flushInlays) of the last build */
  inlayIds = new Map<string, string>();
  /** biased inlays drawn with some faces left out (buried in the host) → the faces drawn, +x −x +y −y +z −z (1 = drawn) */
  inlayFaces = new Map<string, string>();
  /** tests only: draw buried edge segments too (the r18b sleeve-corner regression, the show-through check's control) */
  keepBuriedEdges = false;
  /** the part each segment of the edge lines belongs to (segment order; tests: the kept-edge show-through check) */
  edgeOwners: string[] = [];
  /** the faces each trimmed inner part draws (same order; innerParts.buriedBoxFaces) */
  innerFaces = new Map<string, string>();
  private csgWait = false;
  private inlayMats = new Map<THREE.Material, THREE.Material>();
  /** a flush inlay's material drawn slightly towards the camera, so it wins the shared (coplanar) face of its host (its
   * faces buried in the host are not drawn: buildParts, buriedInlayFaces) */
  /** a box part whose edges run inside another part's solid (the rb1 leg's end blocks, cores and caps inside the
   * sleeve and face shells) is drawn a little deeper (slope-scaled polygon offset), so where its corner sits a fraction
   * of a millimetre under a round-over it never wins a sample (innerParts.ts: the r18c sleeve-corner dots) */
  private innerMaterial(m: THREE.Material): THREE.Material {
    let c = this.innerMats.get(m);
    if (!c) {
      c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey;
      c.polygonOffset = true; c.polygonOffsetFactor = INNER_OFFSET.factor; c.polygonOffsetUnits = INNER_OFFSET.units; c.userData = { ...m.userData, inner: true };
      this.innerMats.set(m, c);
    }
    return c;
  }
  private innerMats = new Map<THREE.Material, THREE.Material>();
  /** box parts drawn with the inner offset at the last build */
  innerIds = new Set<string>();
  private inlayMaterial(m: THREE.Material): THREE.Material {
    let c = this.inlayMats.get(m);
    if (!c) { c = m.clone(); c.polygonOffset = true; c.polygonOffsetFactor = INLAY_OFFSET.factor; c.polygonOffsetUnits = INLAY_OFFSET.units; c.userData = { ...m.userData, inlay: true }; this.inlayMats.set(m, c); }
    return c;
  }
  private flatMaterial(m: MaterialDef | undefined, key: string): THREE.MeshStandardMaterial {
    let mat = this.flatMats.get(key);
    if (!mat) { mat = new THREE.MeshStandardMaterial({ color: hexToNum(materialColor(m)), metalness: m?.kind === 'metal' ? 0.6 : 0.04, roughness: m?.kind === 'metal' ? 0.4 : m?.kind === 'upholstery' ? 0.85 : 0.62 }); this.flatMats.set(key, mat); }
    return mat;
  }
  private clearParts(): void {
    while (this.selRoot.children.length) this.selRoot.remove(this.selRoot.children[0]);
    while (this.partsRoot.children.length) {
      const child = this.partsRoot.children[0];
      this.partsRoot.remove(child);
      child.traverse((n) => {
        const m = n as THREE.Mesh;
        if (n.userData.edgeOverlay || n.userData.partEdges) m.geometry.dispose();
        if (n.userData.edgeOverlay) (m.material as THREE.Material).dispose();
        (n.userData.physMat as THREE.Material | undefined)?.dispose();
        (m as unknown as THREE.InstancedMesh).isInstancedMesh && (m as unknown as THREE.InstancedMesh).dispose();
      });
    }
    for (const g of this.partGeo.values()) { (g.g.userData.fullGeometry as THREE.BufferGeometry | undefined)?.dispose(); g.g.dispose(); g.edges.dispose(); }
    for (const m of this.flatMats.values()) m.dispose();
    for (const m of this.selMats.values()) m.dispose();
    this.partGeo.clear(); this.flatMats.clear(); this.selMats.clear();
    this.partMeshes.clear(); this.partIndex.clear(); this.partLook.clear();
  }
  /** World box of each imported part as drawn: the mesh's own geometry × its (instance) matrix × the scene graph (read-only; Gauge's dump). */
  /** per part the world matrix it is drawn with (mesh × instance) */
  partWorldMatrices(): Map<string, THREE.Matrix4> {
    this.partsRoot.updateMatrixWorld(true);
    const out = new Map<string, THREE.Matrix4>(), mi = new THREE.Matrix4();
    for (const [id, mesh] of this.partMeshes) {
      const m = mesh.matrixWorld.clone(), im = mesh as THREE.InstancedMesh;
      if (im.isInstancedMesh) { im.getMatrixAt(this.partIndex.get(id) ?? 0, mi); m.multiply(mi); }
      out.set(id, m);
    }
    return out;
  }
  partWorldBoxes(): Map<string, THREE.Box3> {
    this.partsRoot.updateMatrixWorld(true);
    const out = new Map<string, THREE.Box3>(), m = new THREE.Matrix4(), mi = new THREE.Matrix4();
    for (const [id, mesh] of this.partMeshes) {
      m.copy(mesh.matrixWorld);
      const im = mesh as THREE.InstancedMesh;
      if (im.isInstancedMesh) { im.getMatrixAt(this.partIndex.get(id) ?? 0, mi); m.multiply(mi); }
      out.set(id, geometryWorldBox(mesh.geometry, m));
    }
    return out;
  }
  /** the drawn quaternion of a part (instance or mesh) */
  partWorldQuaternion(id: string): THREE.Quaternion | undefined {
    const mesh = this.partMeshes.get(id); if (!mesh) return undefined;
    const m = mesh.matrixWorld.clone(), mi = new THREE.Matrix4(), im = mesh as THREE.InstancedMesh;
    if (im.isInstancedMesh) { im.getMatrixAt(this.partIndex.get(id) ?? 0, mi); m.multiply(mi); }
    const q = new THREE.Quaternion(); m.decompose(new THREE.Vector3(), q, new THREE.Vector3()); return q;
  }
  /** Imported parts: count, meshes (≈ draw calls; + 1 for the merged edges), instanced groups, distinct geometries / materials. */
  partStats(): { parts: number; meshes: number; instanced: number; shapes: number; materials: number; looks: boolean; inlays: number } {
    const meshes = this.partsRoot.children.filter((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh[];
    const mats = new Set<THREE.Material>(meshes.map((m) => m.material as THREE.Material));
    return { parts: this.partMeshes.size, meshes: meshes.length, instanced: meshes.filter((m) => (m as THREE.InstancedMesh).isInstancedMesh).length, shapes: this.partGeo.size, materials: mats.size, looks: this.looksOn && !meshes.some((m) => m.userData.flatMat), inlays: this.inlayIds.size };
  }

  /** Point the camera at the imported parts. */
  frameParts(parts: PartDef[]): void {
    if (!parts.length) return;
    // the whole bounding sphere in the pane's real aspect (a narrow pane fits the width), with a small margin
    const b = partsBox(parts);
    this.refreshInsets();
    const w = Math.max(1, this.canvas.parentElement?.clientWidth ?? 1), h = Math.max(1, this.canvas.parentElement?.clientHeight ?? 1);
    const f = insetFrame(w, h, this.insets, this.camera.fov);
    const pose = framePose(b, new THREE.Vector3(...PARTS_VIEW_DIR), f.fov, f.aspect, PARTS_FIT_MARGIN);
    this.controls.target.copy(pose.target);
    this.camera.position.copy(pose.position);
  }

  // ——— dev-only live snapshots (src/devSnap.ts, ?debug=view or ?snap=1 on the dev server) ———
  /** per part with declared edges: the geometry the viewport draws for it right now (scene mesh, not a rebuild) —
   * vertex count, whether it is the CSG build, and the edge profiles measured on it */
  snapDrawn(measure: (p: PartDef, g: THREE.BufferGeometry) => unknown): Record<string, { vertices: number; csg: unknown; bevel: unknown; measured: unknown }> {
    const out: Record<string, { vertices: number; csg: unknown; bevel: unknown; measured: unknown }> = {};
    for (const p of this.partsLast?.parts ?? []) {
      if (!p.edges?.length) continue;
      const m = this.partMeshes.get(p.id); if (!m) continue;
      out[p.id] = { vertices: m.geometry.getAttribute('position').count, csg: m.geometry.userData.csg ?? null, bevel: m.geometry.userData.bevel ?? null, measured: measure(p, m.geometry) };
    }
    return out;
  }
  /** the look the scene mesh of a part is drawn with right now (its material's look id; flat colours: none), and the
   * material's metalness — what spec 6 compares with the JSON material kind */
  partDrawnLook(id: string): { look: string | null; flat: boolean; metalness: number | null } | undefined {
    const m = this.partMeshes.get(id); if (!m) return undefined;
    const mat = (m.material as THREE.MeshStandardMaterial);
    return { look: (m.userData.lookId as string | undefined) ?? null, flat: !!m.userData.flatMat, metalness: typeof mat.metalness === 'number' ? mat.metalness : null };
  }
  /** snapshot-only: hide these parts (and the baked edge lines while any are hidden); [] shows everything again */
  snapHide(ids: string[]): void {
    const hide = new Set(ids);
    for (const [id, m] of this.partMeshes) {
      const im = m as THREE.InstancedMesh;
      if (!im.isInstancedMesh) { m.visible = !hide.has(id); continue; }
      const i = this.partIndex.get(id)!, arr = im.instanceMatrix.array as Float32Array, orig = im.userData.matrices as Float32Array;
      if (hide.has(id)) arr.fill(0, i * 16, i * 16 + 16); else arr.set(orig.subarray(i * 16, i * 16 + 16), i * 16);
      im.instanceMatrix.needsUpdate = true;
    }
    for (const o of this.partsRoot.children) if (o.userData.partEdges) o.visible = !hide.size;
    this.q.kicked = true;
  }
  /** is the view at rest with everything loaded (no tween, textures in, the still frame drawn)? */
  snapState(): { parts: number; tweening: boolean; textures: number; still: boolean; idleMs: number } {
    const now = performance.now();
    return { parts: this.partMeshes.size, tweening: !!this.tween, textures: texturesPending(), still: this.still && this.q.refined, idleMs: now - this.q.lastMove };
  }
  /** put the camera at a preset at once (no tween): view = 'default' (the import framing) or a ViewName; focus = a part
   * id to frame; zoom > 1 moves closer; orbit = [yaw°, pitch°] turned about the target */
  snapPose(o: { view?: string; focus?: string; zoom?: number; orbit?: [number, number]; ortho?: boolean; eye?: number[]; target?: number[]; fov?: number }): string {
    const parts = this.partsLast?.parts ?? [];
    this.tween = null;
    if (this.camera.fov !== 40) { this.camera.fov = 40; this.camera.updateProjectionMatrix(); } // a previous --fov snap
    this.setOrtho(!!o.ortho);
    if (o.view === 'side') o = { ...o, view: 'right' };
    if (o.ortho && o.view && o.view in VIEW_DIRS) {
      this.orthoView(o.view as ViewName);
      // focus in ortho: pan (same direction and scale) so the part's centre is the view's centre; zoom then magnifies about it
      const fp = o.focus ? parts.find((p) => p.id === o.focus) : undefined;
      if (fp) { const c = partsBox([fp]).getCenter(new THREE.Vector3()), d = c.sub(this.controls.target); this.controls.target.add(d); this.camera.position.add(d); this.camera.updateMatrixWorld(); this.controls.update(); }
      if (o.zoom && o.zoom > 0) { this.camera.zoom *= o.zoom; this.camera.updateProjectionMatrix(); }
      this.q.kicked = true;
      return `${o.view} · ortho${fp ? ` · focus ${fp.id}` : ''}${o.zoom ? ` · zoom ×${o.zoom}` : ''}`;
    }
    // an explicit camera (Gauge's fitted customer pose, qa/r18/out/bed-fartest.json): eye / target / vertical fov
    if (o.eye?.length === 3 && o.target?.length === 3) {
      this.camera.position.set(o.eye[0], o.eye[1], o.eye[2]); this.controls.target.set(o.target[0], o.target[1], o.target[2]);
      if (o.fov && o.fov > 0) { this.camera.fov = o.fov; this.camera.updateProjectionMatrix(); }
    } else if (!o.view || o.view === 'default') this.frameParts(parts);
    else if (o.view in VIEW_DIRS) {
      this.refreshInsets();
      const w = Math.max(1, this.canvas.parentElement?.clientWidth ?? 1), h = Math.max(1, this.canvas.parentElement?.clientHeight ?? 1);
      const f = insetFrame(w, h, this.insets, this.camera.fov);
      const pose = framePose(parts.length ? partsBox(parts) : this.sceneBox(), new THREE.Vector3(...VIEW_DIRS[o.view as ViewName]), f.fov, f.aspect, PARTS_FIT_MARGIN);
      this.controls.target.copy(pose.target); this.camera.position.copy(pose.position);
    }
    const part = o.focus ? parts.find((p) => p.id === o.focus) : undefined;
    if (part) {
      const dir = this.camera.position.clone().sub(this.controls.target);
      const w = Math.max(1, this.canvas.parentElement?.clientWidth ?? 1), h = Math.max(1, this.canvas.parentElement?.clientHeight ?? 1);
      const f = insetFrame(w, h, this.insets, this.camera.fov);
      const pose = framePose(partsBox([part]), dir, f.fov, f.aspect, 1.3);
      this.controls.target.copy(pose.target); this.camera.position.copy(pose.position);
    }
    if (o.orbit) {
      const off = this.camera.position.clone().sub(this.controls.target), sph = new THREE.Spherical().setFromVector3(off);
      sph.theta += THREE.MathUtils.degToRad(o.orbit[0]); sph.phi = THREE.MathUtils.clamp(sph.phi - THREE.MathUtils.degToRad(o.orbit[1]), 0.05, Math.PI - 0.05);
      this.camera.position.copy(this.controls.target).add(off.setFromSpherical(sph));
    }
    // (the offset is taken before the position is overwritten: copy(target).add(position − target) collapsed onto the target)
    if (o.zoom && o.zoom > 0) { const off = this.camera.position.clone().sub(this.controls.target).divideScalar(o.zoom); this.camera.position.copy(this.controls.target).add(off); }
    this.camera.updateMatrixWorld();
    this.controls.update();
    this.q.kicked = true;
    return `${o.eye ? `eye ${o.eye.map((v) => Math.round(v)).join(',')}` : o.view ?? 'default'}${part ? ` · focus ${part.id}` : ''}${o.zoom ? ` · zoom ×${o.zoom}` : ''}${o.orbit ? ` · orbit ${o.orbit.join('/')}°` : ''}`;
  }
  /** colour probes for snapshots: a grid of screen samples (every `step` px), each ray-cast to the imported part it
   * shows and the face it hits (top / bottom / ±x / ±z by the world normal); returns canvas pixel coordinates */
  /** dev snapshots: the camera as drawn (world → clip matrix, column-major, and the canvas size), so a script can
   * project the dump's part boxes onto the PNG (scripts/copper-sample.mts) */
  snapCamera(): { viewProj: number[]; position: number[]; canvas: [number, number]; ortho: boolean; studioSphere: number[]; near: number; far: number; fov: number; target: number[] } {
    this.camera.updateMatrixWorld();
    const m = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    return { viewProj: m.toArray(), position: this.camera.position.toArray(), canvas: [this.canvas.width, this.canvas.height], ortho: !!(this.camera as unknown as THREE.OrthographicCamera).isOrthographicCamera, studioSphere: this.studioSphere.value.toArray(), near: this.camera.near, far: this.camera.far, fov: this.camera.fov, target: this.controls.target.toArray() };
  }
  /** dev snapshots: the live material state of every part mesh (what the GPU actually draws with) */
  snapMaterials(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    this.partsRoot.traverse((o) => {
      const mm = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined; if (!mm || Array.isArray(mm)) return;
      const ids = (o.userData.partIds as string[] | undefined) ?? (o.userData.partId ? [o.userData.partId as string] : []);
      const key = ids[0] ?? o.name; if (!key || out[key]) return;
      out[key] = { parts: ids.length, type: mm.type, name: mm.name, color: mm.color?.getHexString(), metalness: mm.metalness, roughness: mm.roughness, map: !!mm.map, roughnessMap: !!mm.roughnessMap, bumpMap: !!mm.bumpMap, envMap: mm.envMap?.name || (mm.envMap ? 'set' : null), envMapIntensity: mm.envMapIntensity, envRotY: mm.envMapRotation?.y, anisotropy: mm.anisotropy, clearcoat: mm.clearcoat, sheen: mm.sheen, specularIntensity: mm.specularIntensity, normal: !!(o as THREE.Mesh).geometry?.getAttribute('normal'), instanced: (o as THREE.InstancedMesh).isInstancedMesh ?? false };
    });
    return out;
  }
  snapProbe(step = 8): { id: string; face: string; x: number; y: number }[] {
    const out: { id: string; face: string; x: number; y: number }[] = [];
    const W = this.canvas.width, H = this.canvas.height, rc = new THREE.Raycaster(), p = new THREE.Vector2(), nm = new THREE.Matrix3();
    const objs = [...this.partsRoot.children, ...this.selRoot.children];
    this.scene.updateMatrixWorld();
    for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) {
      p.set((x / W) * 2 - 1, -(y / H) * 2 + 1);
      rc.setFromCamera(p, this.camera);
      const hit = rc.intersectObjects(objs, false).find((h) => (h.object as THREE.Mesh).isMesh && !h.object.userData.edgeOverlay);
      const hu = hit?.object.userData;
      const id = (hu?.partId ?? (hu?.partIds && hit!.instanceId !== undefined ? hu.partIds[hit!.instanceId] : null)) as string | null;
      if (!id || !hit?.face) continue;
      const n = hit.face.normal.clone();
      if ((hit.object as THREE.InstancedMesh).isInstancedMesh && hit.instanceId !== undefined) { const im = new THREE.Matrix4(); (hit.object as THREE.InstancedMesh).getMatrixAt(hit.instanceId, im); n.applyMatrix3(nm.getNormalMatrix(new THREE.Matrix4().multiplyMatrices(hit.object.matrixWorld, im))); }
      else n.applyMatrix3(nm.getNormalMatrix(hit.object.matrixWorld));
      n.normalize();
      const ax = Math.abs(n.x) > Math.abs(n.y) ? (Math.abs(n.x) > Math.abs(n.z) ? 'x' : 'z') : Math.abs(n.y) > Math.abs(n.z) ? 'y' : 'z';
      const v = ax === 'x' ? n.x : ax === 'y' ? n.y : n.z;
      if (Math.abs(v) < 0.92) continue; // bevels / rounded edges: not a flat face
      out.push({ id, face: ax === 'y' ? (v > 0 ? 'top' : 'bottom') : `${v > 0 ? '+' : '-'}${ax}`, x, y });
    }
    return out;
  }
  /** the still frame as drawn on screen, read in the same task (no preserveDrawingBuffer needed) */
  snapshot(): string {
    if (!this.still) this.applyTier(this.q.motionTier(), true);
    if (this.rig.on) this.rig.render(); else if (!this.q.msaa) this.aaComposer().render(); else this.renderer.render(this.scene, this.camera);
    return this.canvas.toDataURL('image/png');
  }

  /** Escape in the 3D view: drop the chair-part selection (imported-part selection lives in the document). */
  clearSelection(): boolean {
    const had = this.selectedId !== null;
    this.selectedId = null; this.applySelection(); this.pickHandler?.(null);
    return had;
  }

  setChairVisible(on: boolean): void {
    this.chairRoot.visible = on;
    if (!on) {
      this.selectedId = null;
      this.applySelection();
    }
  }

  /** Frame the camera on the chair and/or sketch solids. */
  frame(withChair: boolean, hasSolids: boolean): void {
    if (withChair && hasSolids) {
      this.controls.target.set(320, 400, 0);
      this.camera.position.set(1700, 1200, 2100);
    } else if (hasSolids && !withChair) {
      this.controls.target.set(800, 0, -100);
      this.camera.position.set(1300, 700, 700);
    } else {
      this.controls.target.set(0, 430, 40);
      this.camera.position.set(1280, 860, 1560);
    }
  }

  setChair(parts: PosedPart[]): void {
    const key = parts.map((p) => p.id).join('|');
    if (key !== this.chairKey) {
      this.rebuildChair(parts);
      this.chairKey = key;
    } else {
      for (const part of parts) {
        const mesh = this.chairMeshes.get(part.id);
        if (!mesh) continue;
        mesh.position.set(part.position.x, part.position.y, part.position.z);
        mesh.quaternion.set(part.rotation.x, part.rotation.y, part.rotation.z, part.rotation.w);
        mesh.userData.part = part;
      }
    }
    this.applySelection();
    if (!this.rig.on) this.renderer.render(this.scene, this.camera);
  }

  private rebuildChair(parts: PosedPart[]): void {
    while (this.chairRoot.children.length) {
      const child = this.chairRoot.children[0];
      this.chairRoot.remove(child);
      disposeObject(child);
    }
    this.chairMeshes.clear();
    for (const part of parts) {
      const geom = partGeometry(part);
      const mat = this.materialFor(part);
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(part.position.x, part.position.y, part.position.z);
      mesh.quaternion.set(part.rotation.x, part.rotation.y, part.rotation.z, part.rotation.w);
      mesh.userData.part = part;
      this.chairRoot.add(mesh);
      this.chairMeshes.set(part.id, mesh);
    }
    this.styleDirty = true;
  }

  // ——— display modes, appearances, photoreal export ———
  get displayMode(): DisplayMode { return this.mode; }
  /** Shaded (default), shaded + edge highlight, or realistic (PBR + HDRI + soft shadows + AO + ACES). */
  setDisplayMode(mode: DisplayMode): void { this.mode = mode; this.rig.enable(mode === 'realistic'); this.grid.visible = mode !== 'realistic'; this.styleDirty = true; this.restyle(); }
  /** Real-time HDRI of the realistic mode ('studio' | 'interior'). */
  setEnvironment(name: string): void { this.rig.loadHDRI(name); }
  setAmbientOcclusion(on: boolean): void { this.rig.aoOn = on; }
  /** Appearance (material library id) of each mesh; re-applied in the realistic mode and used by the export. */
  setAppearanceResolver(fn: AppearanceResolver): void { this.resolver = fn; this.styleDirty = true; }
  private infoOf(mesh: THREE.Mesh, root: THREE.Object3D): MeshInfo | null {
    const u = mesh.userData;
    if (u.thread || u.edgeOverlay) return null;
    if (root === this.chairRoot && u.part) return { kind: 'chair', id: u.part.id, name: u.part.name ?? u.part.id, part: u.part };
    if (root === this.asmRoot && u.instance) return { kind: 'instance', id: u.instance, name: mesh.name || u.instance };
    if (root === this.kernelRoot && u.body) return { kind: 'body', id: u.body, name: u.bodyMesh?.name ?? u.body };
    if (root === this.partsRoot && u.partId) return { kind: 'part', id: u.partId, name: u.partId };
    if (root === this.partsRoot && u.partIds) return { kind: 'part', id: u.partIds[0], name: u.partIds[0] };
    if (root === this.sketchRoot) return { kind: 'solid', id: mesh.uuid, name: 'solid' };
    return null;
  }
  private eachMesh(fn: (m: THREE.Mesh, info: MeshInfo) => void): void {
    for (const root of [this.chairRoot, this.kernelRoot, this.asmRoot, this.sketchRoot, this.partsRoot]) {
      if (!root.visible) continue;
      root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || !m.visible) return; const info = this.infoOf(m, root); if (info) fn(m, info); });
    }
  }
  private restyle(): void {
    this.styleDirty = false;
    const real = this.mode === 'realistic', edges = this.mode === 'edges';
    for (const root of [this.chairRoot, this.kernelRoot, this.asmRoot, this.sketchRoot, this.partsRoot]) {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) { if ((o as THREE.LineSegments).isLineSegments && !o.userData.edgeOverlay) o.visible = !real; return; }
        const info = this.infoOf(m, root); if (!info) return;
        if (m.userData.lookId !== undefined) { m.castShadow = m.receiveShadow = real; return; } // imported part: already PBR (its edges are the merged partEdges lines)
        if (real) {
          const id = this.resolver(info);
          if (!m.userData.baseMat) m.userData.baseMat = m.material;
          if (m.userData.physId !== id) {
            (m.userData.physMat as THREE.Material | undefined)?.dispose();
            m.userData.physMat = physicalMaterial(id).clone(); m.userData.physId = id;
          }
          grainUV(m.geometry);
          m.material = m.userData.physMat;
          m.castShadow = m.receiveShadow = true;
        } else if (m.userData.baseMat) { m.material = m.userData.baseMat; m.castShadow = m.receiveShadow = false; }
        if (root !== this.kernelRoot && root !== this.asmRoot && root !== this.partsRoot) this.edgeOverlay(m, edges);
      });
    }
    this.applySelection();
    if (real) this.rig.fit(this.sceneBox());
  }
  private edgeOverlay(m: THREE.Mesh, edges: boolean): void {
    const ov = m.children.find((c) => c.userData.edgeOverlay);
    if (edges && !ov) {
      const l = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 25), new THREE.LineBasicMaterial({ color: 0x15181c }));
      l.userData.edgeOverlay = true; m.add(l);
    } else if (!edges && ov) { m.remove(ov); (ov as THREE.LineSegments).geometry.dispose(); }
  }
  /** Everything visible, as render items (local geometry + world matrix + appearance) for the photoreal export. */
  renderItems(): RenderItem[] {
    this.scene.updateMatrixWorld(true);
    const out: RenderItem[] = [];
    // flush inlays sit 0.3 mm proud in the photoreal export (Cycles has no depth bias; see flushInlays)
    const nudges = this.partsLast ? flushInlayNudge(this.partsLast.parts, this.inlayIds) : new Map<string, [number, number, number]>();
    const P = this.partsRoot.matrixWorld, Pi = P.clone().invert(), whole = (g: THREE.BufferGeometry) => (g.userData.fullGeometry as THREE.BufferGeometry | undefined) ?? g;
    this.eachMesh((m, info) => {
      const im = m as THREE.InstancedMesh;
      const nudge = (id: string, mx: THREE.Matrix4) => { const d = nudges.get(id); return d ? P.clone().multiply(new THREE.Matrix4().makeTranslation(d[0], d[1], d[2])).multiply(Pi).multiply(mx) : mx; };
      if (im.isInstancedMesh) { (im.userData.partIds as string[]).forEach((id, i) => out.push({ id: `part:${id}`, name: id, geometry: whole(im.geometry), matrix: nudge(id, m.matrixWorld.clone().multiply(new THREE.Matrix4().fromArray(im.userData.matrices, i * 16))), appearance: this.resolver({ kind: 'part', id, name: id }), group: id })); return; }
      out.push({ id: info.kind === 'chair' ? info.id : `${info.kind}:${info.id}`, name: info.name, geometry: whole(m.geometry), matrix: info.kind === 'part' ? nudge(info.id, m.matrixWorld.clone()) : m.matrixWorld.clone(), appearance: this.resolver(info), group: info.part ? ((info.part as { body?: string }).body ?? info.id) : info.id });
    });
    return out;
  }
  /** Camera for the "current view" render preset (three.js world, mm). */
  cameraState(): { eye: [number, number, number]; target: [number, number, number]; fovDeg: number } {
    return { eye: this.camera.position.toArray() as [number, number, number], target: this.controls.target.toArray() as [number, number, number], fovDeg: this.camera.fov };
  }

  private materialFor(part: PosedPart): THREE.MeshStandardMaterial {
    const look = (part as DecoPart).deco?.look; // rev 7-P only
    if (look === 'slate') return new THREE.MeshStandardMaterial({ color: 0x232a27, metalness: 0, roughness: 0.6 });
    if (look === 'copper') return new THREE.MeshStandardMaterial({ color: 0xb8683a, metalness: 0.8, roughness: 0.45 });
    if (look === 'brush') return new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0, roughness: 1 });
    if (look === 'ply') return new THREE.MeshStandardMaterial({ color: 0x3a2a1c, metalness: 0, roughness: 0.8 });
    if (part.material === 'steel') {
      return new THREE.MeshStandardMaterial({
        color: 0x7d8790,
        metalness: 0.7,
        roughness: 0.38,
      });
    }
    if (part.material === 'pad') {
      return new THREE.MeshStandardMaterial({
        color: 0x6d4034,
        metalness: 0,
        roughness: 0.92,
      });
    }
    if (part.material === 'leather') {
      return new THREE.MeshStandardMaterial({
        color: 0x3b2418,
        metalness: 0.02,
        roughness: 0.78,
      });
    }
    const map = part.shade === 'dark' ? this.darkMap : this.oakMap;
    return new THREE.MeshStandardMaterial({
      map,
      color: 0xffffff,
      metalness: 0.04,
      roughness: part.shade === 'dark' ? 0.78 : 0.62,
    });
  }

  private applySelection(): void {
    for (const [id, mesh] of this.chairMeshes) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const on = id === this.selectedId;
      mat.emissive.setHex(on ? 0xa56b2c : 0x000000);
      mat.emissiveIntensity = on ? 0.45 : 0;
    }
  }

  private onPointerUp(e: PointerEvent): void {
    if (Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > 5) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    if (this.pickFn) {
      const objs = [...this.kernelRoot.children, ...this.asmRoot.children].filter(() => this.kernelRoot.visible);
      this.scene.updateMatrixWorld();
      const toKernel = this.kernelRoot.matrixWorld.clone().invert();
      this.pickFn(pick3d(this.camera, objs, { x: this.pointer.x, y: this.pointer.y }, { w: rect.width, h: rect.height }, toKernel, { filter: this.pickFilter }));
      return;
    }
    this.raycaster.setFromCamera(this.pointer, this.camera);
    if (this.partMeshes.size) {
      const ph = this.raycaster.intersectObjects([...this.partsRoot.children, ...this.selRoot.children], false);
      const hit = ph[0], hu = hit?.object.userData;
      const id = (hu?.partId ?? (hu?.partIds && hit.instanceId !== undefined ? hu.partIds[hit.instanceId] : null) ?? null) as string | null;
      if (id || !this.chairRoot.visible) {
        this.selectedId = null;
        this.applySelection();
        this.pickHandler?.(null);
        this.partPick?.(id, e.shiftKey);
        return;
      }
    }
    const hits = this.raycaster.intersectObjects(this.chairRoot.children, false);
    const part = (hits[0]?.object.userData.part ?? null) as PosedPart | null;
    this.selectedId = part?.id ?? null;
    this.applySelection();
    this.pickHandler?.(part);
  }

  private lastSize = '';
  private resize(): void {
    const parent = this.canvas.parentElement!;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    // ResizeObserver also fires for sub-pixel / unrelated layout changes: only a real size change reallocates buffers
    if (`${w}x${h}` === this.lastSize) return;
    this.lastSize = `${w}x${h}`;
    this.perf.resizes++; this.taint = performance.now();
    this.renderer.setSize(w, h, false);
    this.canvas.style.position = 'absolute';
    this.canvas.style.inset = '0';
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.camera.aspect = w / h; this.viewH = h;
    this.camera.updateProjectionMatrix();
    this.rig?.setSize(w, h);
    if (this.insetProvider) this.refreshInsets();
  }

  private loop = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // rAF gap after a rendered frame (= that frame's real cost); idle ticks render nothing and aren't counted
    if (this.q.renderedLast && this.perf.last) { const g = tStart - this.perf.last; this.perf.gap += g; this.perf.gapMax = Math.max(this.perf.gapMax, g); }
    this.perf.last = tStart;
    if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + 0.12);
      const e = 1 - Math.pow(1 - tw.t, 3);
      this.camera.position.lerpVectors(tw.from, tw.to, e);
      this.controls.target.lerpVectors(tw.tFrom, tw.tTo, e);
      if (tw.t >= 1) this.tween = null;
    }
    this.controls.dampingFactor = dampingFor(this.prevTick ? tStart - this.prevTick : 1000 / 60); this.prevTick = tStart;
    this.controls.update();
    if (this.orthoOn) this.camera.updateProjectionMatrix();
    if (this.styleDirty && this.partMeshes.size) this.refreshLooks();
    if (this.styleDirty && this.mode !== 'shaded') this.restyle(); else if (this.styleDirty) this.styleDirty = false;
    // imported looks: HDRI image-based light + ACES tone mapping in the default modes too (no shadows / AO there)
    const lite = this.looksOn && this.partMeshes.size > 0 && [...this.partMeshes.values()].some((m) => !m.userData.flatMat);
    if (lite !== this.liteOn) {
      this.liteOn = lite; this.rig.setLite(lite); this.q.kicked = true;
      // the image-based light carries part of the lighting: dim the view's own rig so dark slots (walnut, cognac) stay dark
      this.scene.traverse((o) => { const l = o as THREE.Light; if (!l.isLight || l === this.rig.key || l === this.rig.liteKey || l === this.rig.liteRim) return; l.userData.base ??= l.intensity; l.intensity = l.userData.base * (lite ? LITE_RIG_SCALE : 1); });
    }
    this.syncMetalEnv();
    this.turnMetalEnv();
    if (this.contact) { const v = this.liteOn && !this.rig.on; if (this.contact.visible !== v) { this.contact.visible = v; this.q.kicked = true; } }
    if (this.liteOn) this.rig.placeLiteLights(this.controls.target, Math.max(500, this.camera.position.distanceTo(this.controls.target)));
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // render on demand: only when the camera moved, a tween runs or something changed (kick); a still view costs no GPU
    // time. Moving = the camera travelled more than SETTLE_PX screen pixels since the previous tick (not since the last
    // rendered frame, and relative to the view, so a damping tail ends as soon as it stops being visible). A projection
    // change (resize, view offset) only asks for a frame; pixel-ratio changes don't touch the camera at all.
    const pos = this.camera.position, tgt = this.controls.target, dist = pos.distanceTo(tgt);
    const px = Number.isNaN(this.prevPos.x) ? Infinity : screenMotionPx(pos.distanceTo(this.prevPos), tgt.distanceTo(this.prevTgt), dist, this.camera.fov, this.viewH);
    this.prevPos.copy(pos); this.prevTgt.copy(tgt);
    const pe = this.camera.projectionMatrix.elements, proj = `${pe[0].toFixed(6)},${pe[5].toFixed(6)},${pe[8].toFixed(6)},${pe[9].toFixed(6)}`;
    if (proj !== this.projLast) { this.projLast = proj; this.q.kicked = true; }
    const Q = this.q, prev = Q.lastFrame;
    // the gap since the previous rendered frame is its real cost (CPU submit + the GPU sync it caused + present)
    if (Q.renderedLast && prev && !Q.taintLast) Q.measure(this.still ? -1 : Q.applied, tStart - prev, Q.movingLast && !this.still);
    const camMoving = !!this.tween || px > SETTLE_PX, kicked = Q.kicked;
    // sampled into the tiers only when the pointer / wheel drives the camera (or its damping tail just after); framing,
    // view presets and other programmatic moves render but aren't interaction
    const userDriven = !this.tween && (this.dragging || now - this.inputAt < INPUT_WINDOW_MS);
    Q.kicked = false;
    // moving: the governor's tier. At rest (STILL_AFTER_MS after the last move): one frame at full resolution, full
    // looks, anti-aliased, then nothing until something changes. Realistic mode keeps a 2 s heartbeat.
    let target: number | null = null, still = false;
    if (camMoving) { Q.lastMove = now; Q.refined = false; target = Q.motionTier(); }
    else if (kicked) { target = Q.motionTier(); still = now - Q.lastMove > STILL_AFTER_MS; if (!still) Q.refined = false; else Q.refined = true; }
    else if (!Q.refined && now - Q.lastMove > STILL_AFTER_MS) { Q.refined = true; target = Q.motionTier(); still = true; }
    else if (this.rig.on && now - this.lastRender.t > 2000) { target = Q.applied; still = this.still; }
    Q.renderedLast = target !== null; Q.movingLast = camMoving && userDriven && !still; Q.lastFrame = tStart;
    if (target !== null) Q.nowState = still ? 'still' : 'moving';
    if (target === null) { this.refreshIdleDebug(now); return; }
    const progs0 = (this.renderer.info as { programs?: unknown[] }).programs?.length ?? 0;
    if (target !== Q.applied || still !== this.still) this.applyTier(target, still);
    this.lastRender = { t: now, cam: proj };
    const tR = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (perfOff('view')) { /* A/B: no WebGL draw / present */ } else if (this.rig.on) this.rig.render(); else if (still && !this.q.msaa) this.aaComposer().render(); else this.renderer.render(this.scene, this.camera);
    // frames that built geometry, resized, or compiled shaders (first use) aren't the view's steady cost
    Q.taintLast = now - this.taint < 500 || ((this.renderer.info as { programs?: unknown[] }).programs?.length ?? 0) !== progs0;
    const tE = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (tE - tStart > 16) {
      const np = ((this.renderer.info as { programs?: unknown[] }).programs?.length ?? 0) - progs0;
      markPhase(`view: frame (${still ? 'still' : 'moving'}${np ? `, ${np} new programs` : ''}${now - this.taint < 500 ? ', after a build' : ''})`, tStart, tE);
    }
    this.perf.js += tR - tStart; this.perf.render += tE - tR; this.perf.frames++;
    const progs = (this.renderer.info as { programs?: unknown[] }).programs?.length ?? 0;
    if (progs !== this.perf.programs) { if (this.perf.programs) this.perf.recompiles++; this.perf.programs = progs; }
    this.cameraCb?.(this.camera.quaternion);
    this.fps.n++;
    if (!this.fps.t0) this.fps.t0 = now;
    if (now - this.fps.t0 >= 1000) {
      this.fps.value = (this.fps.n * 1000) / (now - this.fps.t0 || 1); this.fps.n = 0; this.fps.t0 = now;
      const P = this.perf, f = Math.max(1, P.frames);
      P.shown = `frame: js ${(P.js / f).toFixed(1)} ms · render() ${(P.render / f).toFixed(1)} ms · rAF gap avg ${(P.gap / f).toFixed(0)} / max ${P.gapMax.toFixed(0)} ms · programs ${P.programs}${P.recompiles ? ` (+${P.recompiles} new/s)` : ''} · draws ${this.renderer.info.render.calls} · tris ${(this.renderer.info.render.triangles / 1000).toFixed(0)}k · lights ${this.lightCount()} · tex ${this.renderer.info.memory.textures} · setParts ${P.setParts}/s · builds ${P.builds}/s · resizes ${P.resizes}/s${P.long ? ` · long tasks ${P.long}/s (max ${P.longMax.toFixed(0)} ms)` : ''}`;
      this.loafSummary();
      Object.assign(P, { setParts: 0, builds: 0, resizes: 0, frames: 0, js: 0, render: 0, gap: 0, gapMax: 0, recompiles: 0, long: 0, longMax: 0 });
    }
    if (this.debugEl && (now - this.fps.lastDebug > (perfOff('overlay') ? 2000 : 250) || this.debugDirty)) this.refreshDebug(now);
  };
  private lightCount(): string {
    let d = 0, h = 0; this.scene.traverseVisible((o) => { const l = o as THREE.Light; if ((l as THREE.DirectionalLight).isDirectionalLight) d++; else if ((l as THREE.HemisphereLight).isHemisphereLight) h++; });
    return `${d} dir + ${h} hemi`;
  }
  private refreshIdleDebug(now: number): void {
    if (now - this.fps.t0 >= 1000) { this.fps.value = (this.fps.n * 1000) / (now - this.fps.t0 || 1); this.fps.n = 0; this.fps.t0 = now; if (!this.perf.frames) this.perf.shown = 'frame: idle (view still, nothing redrawn)'; }
    if (this.debugEl && (now - this.fps.lastDebug > (perfOff('overlay') ? 2000 : 250) || this.debugDirty)) this.refreshDebug(now);
  }
  /** apply quality tier t: render scale, physical lobes on plain looks, lights, shadows / AO (see QUALITY_TIERS) */
  private applyTier(t: number, still = false): void {
    const T = QUALITY_TIERS[t], Q = this.q;
    const lobes = still || T.lobes; // still frames: full looks (both variants are pre-compiled, see warmVariants)
    const lobesChange = !Q.appliedOnce || lobes !== this.lobesOn;
    Q.applied = t; Q.appliedOnce = true; this.still = still; this.lobesOn = lobes;
    const pr = this.basePixelRatio * (still ? 1 : T.scale);
    if (Math.abs(this.renderer.getPixelRatio() - pr) > 1e-6) { this.renderer.setPixelRatio(pr); this.taint = performance.now(); const sz = this.renderer.getSize(new THREE.Vector2()); this.rig.setPixelRatio(pr); this.rig.setSize(sz.x, sz.y); }
    if (lobesChange) { this.taint = performance.now(); this.applyLobes(lobes); }
    this.rig.setQuality({ shadows: still || T.shadows, ao: still || T.ao });
    this.debugDirty = true;
  }
  /** the still frame's anti-aliasing without context MSAA: render into a 4× multisampled half-float target, then
   * OutputPass (tone mapping + sRGB) to the canvas */
  private aaComposer(): EffectComposer {
    const sz = this.renderer.getSize(new THREE.Vector2()), pr = this.renderer.getPixelRatio(), key = `${sz.x}x${sz.y}@${pr}`;
    if (!this.aa) {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
      const composer = new EffectComposer(this.renderer, rt);
      composer.addPass(new RenderPass(this.scene, this.camera)); composer.addPass(new OutputPass());
      this.aa = { composer, key: '' };
    }
    if (this.aa.key !== key) { this.aa.key = key; this.aa.composer.setPixelRatio(pr); this.aa.composer.setSize(sz.x, sz.y); }
    return this.aa.composer;
  }
  /** plain looks (not leather, not metal) without clearcoat / sheen / anisotropy: the physical shader then costs about
   * what MeshStandardMaterial does; leather keeps its lobes, metals have none */
  private applyLobes(full: boolean): void {
    const mats = new Set<THREE.Material>();
    for (const root of [this.partsRoot, this.selRoot]) root.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => mats.add(x)); });
    for (const m of this.selMats.values()) mats.add(m);
    for (const m0 of mats) {
      const m = m0 as THREE.MeshPhysicalMaterial;
      if (!m.isMeshPhysicalMaterial || m.metalness >= 0.5 || /^leather/.test(String(m.userData.appearance ?? m.name))) continue;
      const u = (m.userData.lobesFull ??= { clearcoat: m.clearcoat, sheen: m.sheen, anisotropy: m.anisotropy });
      m.clearcoat = full ? u.clearcoat : 0; m.sheen = full ? u.sheen : 0; m.anisotropy = full ? u.anisotropy : 0;
    }
  }
  /** Both lobe variants (full / trimmed clearcoat · sheen · anisotropy) of every lobed plain look, as never-drawn
   * clones compiled with the scene's lights and environment: their programs stay cached (a program lives while a
   * material uses it), so a tier change or a still frame swaps variants without a synchronous shader compile (the
   * 0.5–0.7 s long frames during orbit). Without canvas MSAA the still frame renders into a target (linear, no tone
   * mapping: other programs), so those are compiled too. */
  private warmTimer: ReturnType<typeof setTimeout> | null = null;
  private scheduleWarm(): void {
    if (this.warmTimer) clearTimeout(this.warmTimer);
    this.warmTimer = setTimeout(() => {
      this.warmTimer = null;
      const go = () => { if (!this.disposed) this.warmVariants(); };
      const ric = (globalThis as { requestIdleCallback?: (f: () => void, o: { timeout: number }) => number }).requestIdleCallback;
      if (ric) ric(go, { timeout: 3000 }); else go();
    }, 1500);
  }
  private warmVariants(): void {
    if (!this.looksOn || typeof this.renderer.compileAsync !== 'function') return;
    const seen = new Set<string>();
    for (const root of [this.partsRoot, this.selRoot]) root.traverse((o) => {
      const mesh = o as THREE.Mesh, m = mesh.material as THREE.MeshPhysicalMaterial;
      if (!mesh.isMesh || Array.isArray(m) || !m?.isMeshPhysicalMaterial || m.metalness >= 0.5 || /^leather/.test(String(m.userData.appearance ?? m.name))) return;
      const full = (m.userData.lobesFull as { clearcoat: number; sheen: number; anisotropy: number } | undefined) ?? { clearcoat: m.clearcoat, sheen: m.sheen, anisotropy: m.anisotropy };
      if (!(full.clearcoat || full.sheen || full.anisotropy)) return;
      const inst = !!(mesh as THREE.InstancedMesh).isInstancedMesh, key = `${m.uuid}|${inst}`;
      seen.add(key);
      if (this.keepers.has(key)) return;
      this.keepers.set(key, [true, false].map((on) => {
        const c = m.clone(); c.clearcoat = on ? full.clearcoat : 0; c.sheen = on ? full.sheen : 0; c.anisotropy = on ? full.anisotropy : 0;
        const k = inst ? new THREE.InstancedMesh(mesh.geometry, c, 1) : new THREE.Mesh(mesh.geometry, c);
        k.receiveShadow = mesh.receiveShadow; k.castShadow = mesh.castShadow; k.frustumCulled = false;
        this.keeperScene.add(k); return k;
      }));
    });
    for (const [key, ks] of this.keepers) if (!seen.has(key)) { for (const k of ks) { this.keeperScene.remove(k); (k.material as THREE.Material).dispose(); } this.keepers.delete(key); }
    // without KHR_parallel_shader_compile (ANGLE here) compile() still only issues the compiles; the GPU process works
    // on them in the background and the first draw waits for whatever isn't done (compileAsync would just warn)
    // One look per step, each step in its own idle slice: compiling every variant in one go was a single 1.6–1.8 s
    // task on ANGLE (no KHR_parallel_shader_compile) while the view sat still — a long task with no frame, so the
    // overlay's longest-frame line never saw it. Now the worst warm task is one look's programs.
    const parallel = this.renderer.extensions.has('KHR_parallel_shader_compile');
    const issue = (scene: THREE.Scene, target?: THREE.Scene) => { if (parallel) void this.renderer.compileAsync(scene, this.camera, target).catch(() => {}); else this.renderer.compile(scene, this.camera, target); };
    const rt = !this.q.msaa && !this.rig.on;
    const steps: { name: string; run: () => void }[] = [];
    const scratch = new THREE.Scene();
    const one = (objs: THREE.Object3D[], toTarget: boolean) => {
      const parents = objs.map((o) => o.parent);
      for (const o of objs) scratch.add(o);
      const prev = this.renderer.getRenderTarget();
      try {
        if (toTarget) this.renderer.setRenderTarget(this.aaComposer().renderTarget1);
        issue(scratch, this.scene);
      } catch { /* compile is a warm-up only */ } finally {
        this.renderer.setRenderTarget(prev);
        objs.forEach((o, i) => { scratch.remove(o); parents[i]?.add(o); });
      }
    };
    for (const [key, ks] of this.keepers) {
      const look = String((ks[0].material as THREE.Material).name || key);
      steps.push({ name: `view: shader warm (${look})`, run: () => one(ks, false) });
      if (rt) steps.push({ name: `view: shader warm (${look}, still target)`, run: () => one(ks, true) });
    }
    if (rt) {
      // the drawn materials' still-frame (render target) programs: one proxy per material
      const byMat = new Map<THREE.Material, THREE.Mesh>();
      this.partsRoot.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !Array.isArray(m.material) && !byMat.has(m.material)) byMat.set(m.material, m); });
      for (const [mat, mesh] of byMat) steps.push({ name: `view: shader warm (${mat.name || mat.type}, still target)`, run: () => {
        const proxy = (mesh as unknown as THREE.InstancedMesh).isInstancedMesh ? new THREE.InstancedMesh(mesh.geometry, mat, 1) : new THREE.Mesh(mesh.geometry, mat);
        proxy.frustumCulled = false; one([proxy], true);
      } });
    }
    const gen = ++this.warmGen;
    const ric = (globalThis as { requestIdleCallback?: (f: (d: { timeRemaining: () => number }) => void, o: { timeout: number }) => number }).requestIdleCallback;
    const next = () => {
      if (gen !== this.warmGen || this.disposed) return;
      const slice = (d?: { timeRemaining: () => number }) => {
        if (gen !== this.warmGen || this.disposed) return;
        do { const st = steps.shift(); if (!st) return; phase(st.name, st.run); } while (d && d.timeRemaining() > 8 && steps.length);
        if (steps.length) next();
      };
      if (ric) ric(slice, { timeout: 2000 }); else setTimeout(slice, 0);
    };
    if (steps.length) next();
  }
  private warmGen = 0;
  /** overlay refresh; a selection change refreshes at once (no waiting for the next tick at low fps) */
  private refreshDebug(now = performance.now()): void {
    if (!this.debugEl) return;
    this.fps.lastDebug = now; this.debugDirty = false;
    let text: string;
    try { text = this.debugText(); } catch (e) { text = `overlay error: ${(e as Error).message}`; }
    let pre = this.debugEl.querySelector('.vd-text') as HTMLElement | null;
    if (!pre) {
      // collapsible: a one-line summary (fps · what's on screen · motion tier); the details open on click and the choice
      // is remembered. Collapsed by default so it doesn't cover the model.
      this.debugEl.innerHTML = `<div class="vd-head"><button type="button" class="vd-collapse" data-toggle="collapse" data-testid="view-debug-collapse" title="show / hide view details"></button><span class="vd-sum"></span></div><div class="vd-body"><label class="vd-toggle"><input type="checkbox" data-toggle="mirror" data-testid="mirror-metals"> mirror metals (roughness 0.05)</label><div class="vd-text"></div></div>`;
      pre = this.debugEl.querySelector('.vd-text') as HTMLElement;
      let open = false; try { open = globalThis.localStorage?.getItem(DEBUG_OPEN_KEY) === '1'; } catch { /* no storage */ }
      this.debugEl.classList.toggle('vd-collapsed', !open);
      this.debugEl.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).dataset?.toggle !== 'collapse') return;
        const collapsed = this.debugEl!.classList.toggle('vd-collapsed');
        try { globalThis.localStorage?.setItem(DEBUG_OPEN_KEY, collapsed ? '0' : '1'); } catch { /* no storage */ }
        this.refreshDebug();
      });
    }
    pre.textContent = text;
    const collapsed = this.debugEl.classList.contains('vd-collapsed');
    (this.debugEl.querySelector('.vd-collapse') as HTMLElement).textContent = collapsed ? '▸ view' : '▾';
    (this.debugEl.querySelector('.vd-sum') as HTMLElement).textContent = `${this.fps.value.toFixed(0)} fps · ${this.q.summary().replace(/^quality: /, '')}${this.partSel.size ? ` · ${[...this.partSel][0]}` : ''}`;
    this.debugEl.dataset.part = [...this.partSel][0] ?? '';
  }
  private loafAdd(e: LoafEntry): void {
    const L = this.loaf, end = e.startTime + e.duration;
    const dlg = dialogOverlap(e.startTime, e.startTime + e.duration); L.dialog += dlg;
    if (e.duration - dlg > L.worst.ms) {
      const sc = [...(e.scripts ?? [])].sort((a, b) => b.duration - a.duration)[0];
      L.worst = { ms: e.duration - dlg, at: e.startTime, script: sc ? `${sc.invokerType ?? ''} ${sc.invoker ?? ''}${sc.sourceURL ? ` @ ${sc.sourceURL.replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '')}:${sc.sourceCharPosition ?? ''}` : ''} ${sc.duration.toFixed(0)} ms` : 'no script (render / GPU wait)' };
    }
    L.n++; L.max = Math.max(L.max, e.duration - dlg); L.total += e.duration - dlg;
    let sc = 0;
    for (const x of e.scripts ?? []) {
      sc += x.duration;
      const where = `${x.invokerType ?? ''} ${x.invoker ?? ''}${x.sourceFunctionName ? ` → ${x.sourceFunctionName}` : ''}${x.sourceURL ? ` @ ${x.sourceURL.replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '')}:${x.sourceCharPosition ?? ''}` : ''}`.trim();
      L.top.set(where, (L.top.get(where) ?? 0) + x.duration);
    }
    const rs = e.renderStart || end, ls = e.styleAndLayoutStart || end;
    L.script += sc; L.raf += Math.max(0, ls - rs); L.layout += Math.max(0, end - ls); L.rest += Math.max(0, e.duration - sc - Math.max(0, end - rs));
  }
  private loafSummary(): void {
    const L = this.loaf;
    if (!L.supported) { L.shown = 'LoAF: not supported by this browser'; return; }
    const top = [...L.top].sort((a, b) => b[1] - a[1])[0];
    L.shown = L.n
      ? `LoAF ${L.n}/s (max ${L.max.toFixed(0)} ms): scripts ${L.script.toFixed(0)} ms · rAF callbacks ${L.raf.toFixed(0)} ms · style+layout→frame end (paint, commit, present wait) ${L.layout.toFixed(0)} ms · before rendering ${L.rest.toFixed(0)} ms, of ${L.total.toFixed(0)} ms\nLoAF top script: ${top ? `${top[0]} (${top[1].toFixed(0)} ms/s)` : 'none (no script in the slow frames)'}`
      : 'LoAF: no long frames';
    const W = this.longWorst;
    if (W.ms) {
      // phases are matched when shown (a task's own phases are marked by the time its entry arrives)
      const ph = phasesDuring(W.at, W.end).slice(0, 4);
      L.shown += `\nlongest task since load: ${W.ms.toFixed(0)} ms at ${(W.at / 1000).toFixed(1)} s${W.from && W.from !== 'self' ? ` (from ${W.from})` : ''} · ${ph.length ? `during ${ph.map((p) => `${p.name} ${p.ms.toFixed(0)} ms`).join(', ')}` : 'no marked phase (not the import / view / warm / texture code: page load, GC, browser or GPU process)'}`;
    }
    if (L.worst.ms) L.shown += `\nlongest frame since load: ${L.worst.ms.toFixed(0)} ms at ${(L.worst.at / 1000).toFixed(1)} s (${L.worst.script})${L.dialog ? ` · ${L.dialog.toFixed(0)} ms in dialogs excluded` : ''}`;
    Object.assign(L, { n: 0, max: 0, script: 0, raf: 0, layout: 0, rest: 0, total: 0 }); L.top.clear();
  }
  /** ?debug=view toggle: polished metals become mirrors, so a check can see whether the environment reflects at all */
  setMirrorMetals(on: boolean): void {
    this.mirror = on;
    const mats = new Set<THREE.Material>();
    for (const root of [this.partsRoot, this.selRoot]) root.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => mats.add(x)); });
    for (const m of this.selMats.values()) mats.add(m);
    for (const m of mats) { const p = m as THREE.MeshPhysicalMaterial; if (!p.isMeshStandardMaterial || p.metalness < 0.5) continue; p.userData.baseRoughness ??= p.roughness; p.roughness = on ? 0.05 : p.userData.baseRoughness; }
    this.debugDirty = true;
  }
  /** The ?debug=view overlay text (also handy from the console: __maker.view3d.debugText()). */
  debugText(): string {
    const e = this.rig.envInfo();
    const lines = [
      `env: ${e.env}${e.size ? ` ${e.size}px` : ''} · intensity ${e.intensity} · tone ${e.toneMapping} · spec lights ${e.specLights ? 'key+rim' : 'off'} · metals ${e.metalEnv}`,
      `mode: ${this.rig.on ? 'realistic' : this.liteOn ? 'default + looks' : this.looksOn ? 'default (no imported parts)' : 'default, flat colours'} · ${this.partStats().parts} parts · ${this.renderer.info.render.calls} calls`,
      `gl: ${this.glInfo.version} · ${this.glInfo.renderer}${this.software ? ' · SOFTWARE' : ''} · pixel ratio ${this.renderer.getPixelRatio()}`,
      `fps: ${this.fps.value.toFixed(1)} (rendered frames; a still view renders none)`,
      textureStatus(),
      this.perf.shown || 'frame: (measuring…)',
      this.loaf.shown || 'LoAF: (measuring…)',
      this.q.text(),
      `perfoff: ${perfOffList().join(', ') || 'none'} (?perfoff=view,viewcube,overlay,sketch,autosave,renderpoll,observer)`,
    ];
    const id = [...this.partSel][0];
    const mesh = id ? this.partMeshes.get(id) : undefined;
    if (id && mesh) {
      const m = ((mesh as THREE.InstancedMesh).isInstancedMesh ? mesh.material : (mesh.userData.unselMat ?? mesh.material)) as THREE.MeshPhysicalMaterial;
      lines.push(`part ${id}: ${m.type} · look ${this.partLook.get(id) ?? '—'} · metalness ${m.metalness} · roughness ${m.roughness}${m.roughnessMap ? ' ×map' : ''} · clearcoat ${m.clearcoat ?? 0} @${m.clearcoatRoughness ?? 0} · sheen ${m.sheen ?? 0}${m.sheen ? ` @${m.sheenRoughness} #${m.sheenColor.getHexString()}` : ''}${m.userData.lobesFull && !this.lobesOn ? ' (clearcoat / sheen trimmed while moving at this tier)' : m.userData.lobes && m.userData.lobes.sheen !== (m.sheen ?? 0) ? ` (look says ${m.userData.lobes.sheen}: stale module? hard-reload)` : ''} · envMap ${m.envMap ? `${m.envMap.name || 'own'} ×${m.envMapIntensity} (${m.envMap.mapping === THREE.CubeUVReflectionMapping ? 'PMREM CubeUV' : `mapping ${m.envMap.mapping}`}, ${(m.envMap.image as { width?: number } | undefined)?.width ?? '?'}×${(m.envMap.image as { height?: number } | undefined)?.height ?? '?'})` : 'scene'} · maps ${[m.map && 'color', m.roughnessMap && 'roughness', m.metalnessMap && 'metalness', m.bumpMap && `bump ×${m.bumpScale}`, m.normalMap && 'normal'].filter(Boolean).join(', ') || 'none'}${this.mirror && m.metalness >= 0.5 ? ' · MIRROR' : ''}${m.envMap?.name === 'metal-studio' ? ` · studio yaw ${((m.envMapRotation.y * 180) / Math.PI).toFixed(0)}°` : ''}`);
      const gm = mesh.geometry, bv = gm.userData.bevel as { radius: number; segments?: number; why?: string } | undefined;
      lines.push(`geometry ${id}: ${gm.type} · ${gm.attributes.position.count} verts · bevel ${bv ? (bv.radius ? `${bv.radius.toFixed(2)} mm × ${bv.segments} segments (rounded box)` : `none (${bv.why})`) : '— (not tagged)'}`);
    } else if (id) lines.push(`part ${id}: selected (${this.partSel.size}) but not drawn in the view${this.deferred ? ' yet (waiting for the geometry engine)' : ''} — parts drawn: ${this.partMeshes.size}`);
    else lines.push('part: (select a part, in the view or the Browser panel, to see its material)');
    return lines.join('\n');
  }

  dispose(): void {
    this.disposed = true; this.offTex();
    for (const ks of this.keepers.values()) for (const k of ks) (k.material as THREE.Material).dispose();
    this.keepers.clear();
    cancelAnimationFrame(this.raf);
    this.controls.dispose();
    this.rig.dispose();
    this.renderer.dispose();
    this.oakMap.dispose();
    this.darkMap.dispose();
  }
}

function readGlInfo(r: THREE.WebGLRenderer): { version: string; renderer: string } {
  try {
    const gl = r.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const unmasked = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    return { version: r.capabilities.isWebGL2 ? 'WebGL2' : 'WebGL1', renderer: unmasked || 'unknown' };
  } catch { return { version: '?', renderer: 'unknown' }; }
}
function makeDebugOverlay(host: HTMLElement): HTMLElement {
  const el = document.createElement('pre');
  el.className = 'view-debug'; el.dataset.testid = 'view-debug';
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.appendChild(el);
  return el;
}

function stripeTexture(base: string, dark: string, light: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');
  g.fillStyle = base;
  g.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 6) {
    g.fillStyle = x % 12 === 0 ? dark : light;
    g.globalAlpha = x % 12 === 0 ? 0.55 : 0.28;
    g.fillRect(x, 0, x % 12 === 0 ? 2 : 1, 128);
  }
  g.globalAlpha = 0.35;
  g.fillStyle = light;
  for (let i = 0; i < 18; i++) {
    const y = (i * 37) % 128;
    const x = (i * 53) % 110;
    g.fillRect(x, y, 14, 2);
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Parts above this count fall back to flat colours (keeps very large assemblies interactive). */
export const LOOKS_MAX_PARTS = 2500;
/** This many identical parts with one look draw as a single InstancedMesh. */
export const INSTANCE_MIN = 4;
/** Rig light scale while the image-based light is on (default-mode PBR looks). */
export const LITE_RIG_SCALE = 0.65;
/** Same shape → same key → one shared geometry (position / rotation live on the mesh matrix). */
export function geometryKey(p: PartDef): string {
  return p.kind === 'extrusion' ? `e|${p.dimensions.depth}|${JSON.stringify(p.profile.outer)}|${JSON.stringify(p.profile.holes ?? [])}${p.profile.loft ? `|${JSON.stringify(p.profile.loft.outer)}` : ''}` : `${p.kind}|${JSON.stringify(p.dimensions)}`;
}

function makeSolidMesh(s: Solid): THREE.Mesh {
  return makeMesh(solidGeometry(s), s.kind === 'box' ? 0x6b8f71 : 0x6a8499);
}

function makeMesh(geom: THREE.BufferGeometry, color: number): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color,
    metalness: 0.15,
    roughness: 0.55,
  });
  const mesh = new THREE.Mesh(geom, mat);
  const edges = new THREE.EdgesGeometry(geom);
  const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xd8e0e8 }));
  mesh.add(line);
  return mesh;
}

function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat && 'dispose' in mat) mat.dispose();
  });
}
