/**
 * Photoreal render job settings (the app's Render dialog → dev-server job runner → Blender / Cycles).
 * Pure data + validation; the Blender script (tools/blender/photoreal.py) reads the same JSON.
 */
import { APPEARANCES, type Appearance } from './materials';

export type RenderMode = 'still' | 'turntable' | 'animation';
export type CameraPreset = 'front-three-quarter' | 'front' | 'side' | 'rear-three-quarter' | 'top-three-quarter' | 'closeup' | 'current';
export type LightingPreset = 'studio' | 'photo-studio' | 'living-room' | 'loft' | 'empty-room';
export type GroundMode = 'backdrop' | 'shadow-catcher' | 'none';

export interface Lighting { id: LightingPreset; label: string; hdri: string; strength: number; rotationDeg: number; showHdri: boolean; ground: GroundMode; key: boolean }
/** CC0 HDRIs from Poly Haven (downloaded to tools/hdri on the box; see docs/photoreal.md). */
export const LIGHTING: Lighting[] = [
  { id: 'studio', label: 'Studio (seamless backdrop + softboxes)', hdri: 'studio_small_09_2k.hdr', strength: 0.55, rotationDeg: 120, showHdri: false, ground: 'backdrop', key: true },
  { id: 'photo-studio', label: 'Photo studio (warm, shadow catcher)', hdri: 'brown_photostudio_02_2k.hdr', strength: 1.0, rotationDeg: 200, showHdri: true, ground: 'shadow-catcher', key: false },
  { id: 'living-room', label: 'Living room (daylight interior)', hdri: 'kiara_interior_2k.hdr', strength: 1.0, rotationDeg: 40, showHdri: true, ground: 'shadow-catcher', key: false },
  { id: 'loft', label: 'Loft (big windows)', hdri: 'lebombo_2k.hdr', strength: 1.0, rotationDeg: 150, showHdri: true, ground: 'shadow-catcher', key: false },
  { id: 'empty-room', label: 'Empty room (soft, neutral)', hdri: 'small_empty_room_3_2k.hdr', strength: 1.2, rotationDeg: 0, showHdri: true, ground: 'shadow-catcher', key: false },
];
export const CAMERA_PRESETS: { id: CameraPreset; label: string; azDeg: number; elDeg: number; lensMm: number }[] = [
  { id: 'front-three-quarter', label: 'Front three-quarter', azDeg: 38, elDeg: 14, lensMm: 55 },
  { id: 'front', label: 'Front', azDeg: 0, elDeg: 8, lensMm: 60 },
  { id: 'side', label: 'Side', azDeg: 90, elDeg: 6, lensMm: 60 },
  { id: 'rear-three-quarter', label: 'Rear three-quarter', azDeg: 145, elDeg: 18, lensMm: 55 },
  { id: 'top-three-quarter', label: 'High three-quarter', azDeg: 35, elDeg: 38, lensMm: 50 },
  { id: 'closeup', label: 'Close-up of the selection / detail', azDeg: 62, elDeg: 12, lensMm: 100 },
  { id: 'current', label: 'Current 3D view camera', azDeg: 0, elDeg: 0, lensMm: 50 },
];

export interface RenderSettings {
  mode: RenderMode;
  camera: CameraPreset;
  /** for camera "current": eye / target in three.js world mm, vertical fov in degrees */
  view?: { eye: [number, number, number]; target: [number, number, number]; fovDeg: number };
  /** item ids the close-up frames (and depth of field focuses on); empty = whole model */
  focusIds: string[];
  lighting: LightingPreset;
  ground?: GroundMode;
  width: number; height: number;
  samples: number;
  denoise: boolean;
  /** depth of field: f-stop (0 = off) */
  fstop: number;
  /** turntable / animation length and rate */
  frames: number; fps: number;
  /** animation: name of the glTF animation to play (the export bakes e.g. "recline") */
  animation?: string;
  /** round edges with a shader bevel (mm, 0 = off): CAD edges are otherwise razor sharp */
  bevelMm: number;
  /** output file stem */
  name: string;
}

export const DEFAULT_SETTINGS: RenderSettings = {
  mode: 'still', camera: 'front-three-quarter', focusIds: [], lighting: 'studio', width: 1600, height: 1000, samples: 128, denoise: true,
  fstop: 5.6, frames: 96, fps: 24, bevelMm: 1.2, name: 'render',
};
/** Quick preset for the app's "Draft" button. */
export const DRAFT: Partial<RenderSettings> = { width: 800, height: 500, samples: 24 };

const clampInt = (v: unknown, lo: number, hi: number, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
/** Normalise settings from the dialog / an HTTP request: unknown values fall back to defaults, numbers are clamped. */
export function checkSettings(o: Partial<RenderSettings>): RenderSettings {
  const s = { ...DEFAULT_SETTINGS, ...o };
  if (!['still', 'turntable', 'animation'].includes(s.mode)) throw new Error(`Unknown render mode “${s.mode}”.`);
  if (!CAMERA_PRESETS.some((c) => c.id === s.camera)) throw new Error(`Unknown camera preset “${s.camera}”.`);
  if (!LIGHTING.some((l) => l.id === s.lighting)) throw new Error(`Unknown lighting preset “${s.lighting}”.`);
  if (s.camera === 'current' && !s.view) throw new Error('The “current view” camera needs the 3D view’s camera.');
  if (s.ground && !['backdrop', 'shadow-catcher', 'none'].includes(s.ground)) throw new Error(`Unknown ground “${s.ground}”.`);
  const name = String(s.name ?? 'render').replace(/[^a-z0-9._-]+/gi, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60) || 'render';
  return {
    ...s, name,
    focusIds: Array.isArray(s.focusIds) ? s.focusIds.map(String).slice(0, 500) : [],
    width: clampInt(s.width, 64, 3840, 1600), height: clampInt(s.height, 64, 2160, 1000),
    samples: clampInt(s.samples, 1, 4096, 128), frames: clampInt(s.frames, 2, 720, 96), fps: clampInt(s.fps, 1, 60, 24),
    fstop: Math.max(0, Math.min(64, Number(s.fstop) || 0)), bevelMm: Math.max(0, Math.min(10, Number(s.bevelMm) || 0)), denoise: s.denoise !== false,
  };
}
export const frameCount = (s: RenderSettings) => (s.mode === 'still' ? 1 : s.frames);

/** Everything the Blender script needs besides the .glb: settings, the resolved presets and the material library. */
export interface JobSpec { settings: RenderSettings; lighting: Lighting; camera: (typeof CAMERA_PRESETS)[number]; appearances: Appearance[]; hdriDir: string }
export function jobSpec(s: RenderSettings, hdriDir: string): JobSpec {
  return { settings: s, lighting: LIGHTING.find((l) => l.id === s.lighting)!, camera: CAMERA_PRESETS.find((c) => c.id === s.camera)!, appearances: APPEARANCES, hdriDir };
}

/** Parse one line of Blender / Cycles output into progress (null when the line carries none). */
export function parseProgress(line: string): { frame?: number; sample?: number; samples?: number; remaining?: number; phase?: string } | null {
  const out: { frame?: number; sample?: number; samples?: number; remaining?: number; phase?: string } = {};
  const fr = /Fra:(\d+)/.exec(line); if (fr) out.frame = +fr[1];
  const sm = /Sample (\d+)\/(\d+)/.exec(line); if (sm) { out.sample = +sm[1]; out.samples = +sm[2]; }
  const rm = /Remaining:(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)/.exec(line); if (rm) out.remaining = ((+(rm[1] ?? 0)) * 3600 + +rm[2] * 60 + +rm[3]) * 1000;
  const ph = /\| (Denoising|Synchronizing object|Loading render kernels|Updating [A-Za-z ]+|Building BVH[^|]*|Finished)/.exec(line); if (ph) out.phase = ph[1].trim();
  const mk = /^MAKER (\w+)/.exec(line); if (mk) out.phase = mk[1];
  return Object.keys(out).length ? out : null;
}
