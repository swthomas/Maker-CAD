/**
 * "Realistic" display mode of the 3D view: HDRI image-based lighting (PMREM), a soft-shadowed key light, a shadow
 * catcher ground, ground-truth ambient occlusion (GTAO) and ACES filmic tone mapping, with the appearance library's
 * physical materials. The plain shaded mode stays the default (fast, and what the tests and screenshots expect).
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const TONE_NAMES: Record<number, string> = { [THREE.NoToneMapping]: 'none', [THREE.ACESFilmicToneMapping]: 'ACES', [THREE.AgXToneMapping]: 'AgX', [THREE.NeutralToneMapping]: 'Neutral' };
/** Default view with looks: Khronos PBR Neutral tone mapping (a lit face shows its base colour; ACES brightened and
 * desaturated midtones: saddle-tan leather read as pale peach). `?tone=aces|agx|neutral&exposure=x` for A/B checks. */
export const LITE_TONE = (() => {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  const t = q?.get('tone'), e = Number(q?.get('exposure'));
  return { mapping: t === 'aces' ? THREE.ACESFilmicToneMapping : t === 'agx' ? THREE.AgXToneMapping : THREE.NeutralToneMapping, exposure: e > 0 ? e : LITE_EXPOSURE } // 0.88: lit faces of the JSON hex land on the hex (real-GPU ΔE probes, scripts/snap-colors.mts);
})();
import { LITE_ENV_INTENSITY, LITE_EXPOSURE, LITE_LIGHTS, metalStudioRadiance } from './liteLights';

export type DisplayMode = 'shaded' | 'edges' | 'realistic';
export const DISPLAY_MODES: { id: DisplayMode; label: string }[] = [
  { id: 'shaded', label: 'Shaded' },
  { id: 'edges', label: 'Shaded + edge highlight' },
  { id: 'realistic', label: 'Realistic (PBR, HDRI, shadows, AO)' },
];
/** Real-time HDRIs (1k, CC0 Poly Haven) served from public/hdri/. */
export const VIEW_HDRI: Record<string, string> = { studio: '/hdri/studio_small_09_1k.hdr', interior: '/hdri/kiara_interior_1k.hdr' };

export { LITE_ENV_INTENSITY } from './liteLights';

export class RealisticRig {
  readonly key: THREE.DirectionalLight;
  readonly ground: THREE.Mesh;
  private composer: EffectComposer | null = null;
  private gtao: GTAOPass | null = null;
  private env: THREE.Texture | null = null;
  private room: THREE.Texture | null = null;
  private pmrem: THREE.PMREMGenerator;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private active = false;
  hdri = 'studio';
  aoOn = true;
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.key = new THREE.DirectionalLight(0xfff3e6, 2.2);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.radius = 6; this.key.shadow.blurSamples = 16; this.key.shadow.bias = -0.0004; this.key.shadow.normalBias = 0.6;
    this.key.visible = false;
    scene.add(this.key, this.key.target);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.32, color: 0x000000 }));
    this.ground.receiveShadow = true; this.ground.visible = false; this.ground.name = 'shadow-catcher';
    scene.add(this.ground);
  }
  get on(): boolean { return this.active; }
  private lite = false;
  /** Default-view specular lights (key from the camera's upper left, rim from behind): flat metal faces lit by an even
   * environment alone read as paint; these give copper / brass / steel and leather a moving highlight. */
  readonly liteKey = new THREE.DirectionalLight(LITE_LIGHTS.key.color, LITE_LIGHTS.key.intensity);
  readonly liteRim = new THREE.DirectionalLight(LITE_LIGHTS.rim.color, LITE_LIGHTS.rim.intensity);
  private liteAdded = false;
  /** What the default view is lit with (also logged once to the console as "[maker-cad] view env: …"). */
  envInfo(): { env: string; size: number; intensity: number; toneMapping: string; specLights: boolean; metalEnv: string } {
    const e = this.scene.environment as (THREE.Texture & { image?: { width?: number; height?: number } }) | null;
    return { env: !e ? 'none' : e === this.room ? 'RoomEnvironment (PMREM)' : e === this.env ? `HDRI ${this.hdri} (PMREM)` : 'other', size: e?.image?.height ?? e?.image?.width ?? 0, intensity: this.scene.environmentIntensity, toneMapping: `${TONE_NAMES[this.renderer.toneMapping] ?? String(this.renderer.toneMapping)} ×${this.renderer.toneMappingExposure}`, specLights: this.liteKey.visible, metalEnv: this.studio ? 'studio (PMREM)' : 'none' };
  }
  private studio: THREE.Texture | null = null;
  /** PMREM'd metal studio (liteLights.METAL_STUDIO), generated from data: no file, works on software WebGL too. */
  metalEnv(): THREE.Texture {
    if (this.studio) return this.studio;
    // equirect in three's convention: u = atan2(z, x) / 2π + 0.5, v = asin(y) / π + 0.5 (row 0 = v 0, no flipY).
    // Half float: linear filtering of it is core WebGL2 (float32 needs OES_texture_float_linear, missing on some
    // software / mobile GPUs, where PMREM would sample black).
    const W = 256, H = 128, data = new Uint16Array(W * H * 4), h = THREE.DataUtils.toHalfFloat;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const phi = ((i + 0.5) / W - 0.5) * Math.PI * 2, th = ((j + 0.5) / H - 0.5) * Math.PI;
      const r = metalStudioRadiance([Math.cos(th) * Math.cos(phi), Math.sin(th), Math.cos(th) * Math.sin(phi)]), k = (j * W + i) * 4;
      data[k] = h(r); data[k + 1] = h(r * 0.98); data[k + 2] = h(r * 0.95); data[k + 3] = h(1);
    }
    const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.mapping = THREE.EquirectangularReflectionMapping; tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    this.studio = this.pmrem.fromEquirectangular(tex).texture; tex.dispose();
    this.studio.name = 'metal-studio';
    this.logEnv();
    return this.studio;
  }
  private logged = '';
  private logEnv(): void {
    const i = this.envInfo(), line = `[maker-cad] view env: ${i.env}${i.size ? ` ${i.size}px` : ''} · intensity ${i.intensity} · tone ${i.toneMapping} · spec lights ${i.specLights ? 'key+rim' : 'off'} · metals ${i.metalEnv} · mode ${this.active ? 'realistic' : this.lite ? 'default (looks)' : 'default (flat)'}`;
    if (line !== this.logged) { this.logged = line; console.log(line); }
  }
  /** Keep the default-view key / rim lights fixed relative to the camera (call each frame). */
  placeLiteLights(target: THREE.Vector3, r: number): void {
    if (!this.liteKey.visible) return;
    const q = this.camera.quaternion;
    const off = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(q).multiplyScalar(r).add(target);
    this.liteKey.position.copy(off(...LITE_LIGHTS.key.offset)); this.liteKey.target.position.copy(target);
    this.liteRim.position.copy(off(...LITE_LIGHTS.rim.offset)); this.liteRim.target.position.copy(target);
  }
  /** Default-mode lighting for PBR looks: image-based light (a generated room environment) and ACES tone
   * mapping straight to the canvas, without the shadow map, ground or AO composer of the realistic mode. */
  setLite(on: boolean): void {
    this.lite = on;
    if (this.active) return;
    this.renderer.toneMapping = on ? LITE_TONE.mapping : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = on ? LITE_TONE.exposure : 1;
    if (on) {
      if (!this.room) this.room = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      // the evenly lit room (generated, no download) rather than the studio HDRI: metals always have something
      // bright to reflect, so copper / brass / steel read as metal from every angle
      this.scene.environment = this.room;
      this.scene.environmentIntensity = LITE_ENV_INTENSITY;
    } else this.scene.environment = null;
    if (!this.liteAdded) { this.liteAdded = true; this.scene.add(this.liteKey, this.liteKey.target, this.liteRim, this.liteRim.target); }
    this.liteKey.visible = this.liteRim.visible = on;
    this.logEnv();
  }
  get liteOn(): boolean { return this.lite; }
  enable(on: boolean): void {
    this.active = on;
    this.key.visible = this.ground.visible = on;
    this.renderer.shadowMap.enabled = on && this.quality.shadows;
    this.renderer.shadowMap.type = THREE.VSMShadowMap; // soft (blurred) shadows
    this.renderer.toneMapping = on ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = on ? 1.0 : 1;
    if (on) {
      if (!this.room) this.room = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture; // until the HDRI arrives
      this.scene.environment = this.env ?? this.room;
      this.scene.environmentIntensity = 0.9;
      this.loadHDRI(this.hdri);
      this.liteKey.visible = this.liteRim.visible = false; // realistic has its own key light and the HDRI
    } else { this.scene.environment = null; if (this.lite) this.setLite(true); }
    this.logEnv();
  }
  private loading = '';
  loadHDRI(name: string): void {
    this.hdri = name;
    const url = VIEW_HDRI[name]; if (!url || this.loading === url) return;
    this.loading = url;
    new HDRLoader().load(url, (tex) => {
      const t = this.pmrem.fromEquirectangular(tex).texture; tex.dispose();
      this.env?.dispose(); this.env = t;
      if (this.active) { this.scene.environment = t; this.logEnv(); }
    }, undefined, () => { this.loading = ''; /* keep the room environment */ });
  }
  /** Fit the key light's shadow camera and the ground to the visible model (world box, mm). */
  fit(box: THREE.Box3): void {
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(200, box.getSize(new THREE.Vector3()).length() * 0.6);
    this.key.position.set(c.x + r * 0.9, c.y + r * 2.2, c.z + r * 1.3);
    this.key.target.position.copy(c);
    const cam = this.key.shadow.camera;
    cam.left = cam.bottom = -r * 1.2; cam.right = cam.top = r * 1.2; cam.near = r * 0.2; cam.far = r * 6;
    cam.updateProjectionMatrix();
    this.ground.position.set(c.x, box.min.y - 0.5, c.z);
    this.ground.scale.set(r * 8, 1, r * 8);
  }
  private quality = { shadows: true, ao: true };
  /** adaptive-quality trims (the view's tiers): shadow map and GTAO off at the cheap tiers */
  setQuality(q: { shadows: boolean; ao: boolean }): void {
    this.quality = { ...q };
    this.renderer.shadowMap.enabled = this.active && q.shadows;
    this.key.castShadow = q.shadows;
  }
  get qualityState(): { shadows: boolean; ao: boolean } { return this.quality; }
  private msaaTargets = false;
  /** multisampled composer targets (the canvas has no MSAA): set before the first realistic frame */
  setMsaaTargets(on: boolean): void { this.msaaTargets = on; }
  setPixelRatio(pr: number): void { this.composer?.setPixelRatio(pr); }
  setSize(w: number, h: number): void { this.composer?.setSize(w, h); }
  render(): void {
    if (!this.composer) {
      const size = this.renderer.getSize(new THREE.Vector2());
      this.composer = this.msaaTargets ? new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 })) : new EffectComposer(this.renderer);
      if (this.msaaTargets) this.composer.setSize(size.x, size.y);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.gtao = new GTAOPass(this.scene, this.camera, size.x, size.y);
      this.gtao.updateGtaoMaterial({ radius: 60, distanceExponent: 1.2, thickness: 6, scale: 1.0, samples: 12 });
      this.gtao.blendIntensity = 0.85;
      this.composer.addPass(this.gtao);
      this.composer.addPass(new OutputPass()); // ACES tone mapping + sRGB
    }
    if (this.gtao) this.gtao.enabled = this.aoOn && this.quality.ao;
    this.composer.render();
  }
  dispose(): void { this.composer?.dispose(); this.env?.dispose(); this.room?.dispose(); this.pmrem.dispose(); }
}
