/**
 * App side of the photoreal workstream: the Render… dialog (camera / lighting / quality / depth of field /
 * turntable or recline animation), the export to .glb with materials, and the Appearance… picker per body.
 */
import * as THREE from 'three';
import { formDialog, type Values } from './dialog';
import { APPEARANCES, appearanceById } from '../render/materials';
import { CAMERA_PRESETS, LIGHTING, checkSettings, type RenderSettings } from '../render/job';
import { prepareItem, partMatrixOf, type PosedLike, type RenderItem } from '../render/renderScene';
import { writeGLB } from '../render/gltf';
import type { DisplayMode } from '../render/realisticView';

export const QUALITY: Record<string, { label: string; width: number; height: number; samples: number }> = {
  draft: { label: 'Draft (800 × 500, 24 samples)', width: 800, height: 500, samples: 24 },
  standard: { label: 'Standard (1600 × 1000, 128 samples)', width: 1600, height: 1000, samples: 128 },
  high: { label: 'High (2400 × 1500, 256 samples)', width: 2400, height: 1500, samples: 256 },
  video: { label: 'Video (960 × 600, 32 samples / frame)', width: 960, height: 600, samples: 32 },
};

export interface PhotorealCtx {
  items: () => RenderItem[];
  camera: () => { eye: [number, number, number]; target: [number, number, number]; fovDeg: number };
  /** chair shown and posable: lever angle range + pose at a lever angle (recline animation) */
  chair: () => { visible: boolean; maxDeg: number; pose: (deg: number) => PosedLike[] } | null;
  /** ids of the current 3D selection (close-up / focus) */
  selection: () => string[];
}

/** Recline: hold upright, recline (eased), hold reclined. */
export function reclineDegrees(frames: number, maxDeg: number): number[] {
  const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
  const h0 = Math.round(frames * 0.15), h1 = Math.round(frames * 0.2), mv = frames - h0 - h1;
  return Array.from({ length: frames }, (_, k) => maxDeg * (k < h0 ? 0 : k >= h0 + mv ? 1 : ease((k - h0) / Math.max(1, mv - 1))));
}

/** Settings from the dialog values (pure, tested). */
export function settingsFromForm(v: Values, ctx: Pick<PhotorealCtx, 'camera' | 'selection'>): RenderSettings {
  const q = QUALITY[String(v.quality)] ?? QUALITY.standard;
  const mode = String(v.mode) as RenderSettings['mode'];
  const camera = String(v.camera) as RenderSettings['camera'];
  return checkSettings({
    mode, camera, lighting: String(v.lighting) as RenderSettings['lighting'],
    ground: v.ground === 'auto' ? undefined : (String(v.ground) as RenderSettings['ground']),
    width: q.width, height: q.height, samples: q.samples, denoise: v.denoise !== false,
    fstop: v.dof ? Number(v.fstop) || 4 : 0, frames: Number(v.frames) || 96, fps: 24,
    focusIds: camera === 'closeup' ? ctx.selection() : [], bevelMm: v.bevel === false ? 0 : 1.2,
    ...(camera === 'current' ? { view: ctx.camera() } : {}),
    ...(mode === 'animation' ? { animation: 'recline' } : {}),
    name: String(v.name || 'render'),
  });
}

/** The Render… dialog → settings (null = cancelled). */
export async function renderDialog(ctx: PhotorealCtx): Promise<RenderSettings | null> {
  const ch = ctx.chair();
  const sel = ctx.selection();
  const v = await formDialog('Photoreal render (Blender / Cycles)', [
    { key: 'mode', label: 'Output', type: 'select', value: 'still', options: [['still', 'Still image'], ['turntable', 'Turntable video (camera orbits)'], ...(ch?.visible ? [['animation', 'Recline video (the lever goes upright → full)'] as [string, string]] : [])] },
    { key: 'camera', label: 'Camera', type: 'select', value: 'front-three-quarter', options: CAMERA_PRESETS.map((c) => [c.id, c.id === 'closeup' ? `${c.label}${sel.length ? ` (${sel.length} selected)` : ' (select a part first, else whole model)'}` : c.label] as [string, string]) },
    { key: 'lighting', label: 'Lighting', type: 'select', value: 'studio', options: LIGHTING.map((l) => [l.id, l.label] as [string, string]) },
    { key: 'ground', label: 'Ground', type: 'select', value: 'auto', options: [['auto', 'Preset default'], ['backdrop', 'Seamless backdrop'], ['shadow-catcher', 'Shadow catcher (on the HDRI)'], ['none', 'None']] },
    { key: 'quality', label: 'Quality', type: 'select', value: 'standard', options: Object.entries(QUALITY).map(([k, q]) => [k, q.label] as [string, string]), hint: 'Rendered on this machine’s CPU with OpenImageDenoise; Draft takes seconds, High a few minutes' },
    { key: 'frames', label: 'Frames', type: 'text', value: '96', hint: '24 fps; 96 frames = 4 s', when: (x) => x.mode !== 'still' },
    { key: 'dof', label: 'Depth of field', type: 'check', value: true },
    { key: 'fstop', label: 'f-stop', type: 'text', value: '5.6', hint: 'Lower = shallower focus (2.8 for close-ups)', when: (x) => !!x.dof },
    { key: 'bevel', label: 'Round sharp CAD edges', type: 'check', value: true, hint: '1.2 mm shader bevel: catches light like real eased edges' },
    { key: 'denoise', label: 'Denoise (OpenImageDenoise)', type: 'check', value: true },
    { key: 'name', label: 'Name', type: 'text', value: 'render' },
  ], { ok: 'Render', note: 'Exports the visible model as glTF with materials and renders it with Blender Cycles in the background; progress and the result appear in the dock.',
    validate: (x) => (x.mode !== 'still' && !(Number(x.frames) >= 2 && Number(x.frames) <= 720) ? 'Frames must be 2 to 720.' : x.dof && !(Number(x.fstop) > 0) ? 'The f-stop must be a positive number.' : null) });
  if (!v) return null;
  return settingsFromForm(v, ctx);
}

/** The visible model as a .glb (grain-oriented, with materials; recline keyframes for the animation mode). */
export function exportGLB(ctx: PhotorealCtx, s: RenderSettings): Uint8Array {
  const raw = ctx.items();
  if (!raw.length) throw new Error('Nothing to render: the 3D view is empty.');
  const items = raw.map(prepareItem);
  const ch = ctx.chair();
  let animation;
  if (s.mode === 'animation' && ch?.visible) {
    const frames = reclineDegrees(s.frames, ch.maxDeg).map((deg) => {
      const m = new Map<string, THREE.Matrix4>();
      for (const p of ch.pose(deg)) m.set(p.id, partMatrixOf(p));
      return m;
    });
    animation = { name: 'recline', fps: s.fps, frames };
  }
  return writeGLB(items, { scene: s.name, animation });
}

/** Appearance… picker: one look for the chosen body / part ids (or reset to the default). */
export async function appearanceDialog(targets: { id: string; name: string; current: string }[], preselect: string[]): Promise<{ ids: string[]; look: string | null } | null> {
  if (!targets.length) return null;
  const groups = ['wood', 'leather', 'fabric', 'stone', 'metal', 'plastic'];
  const opts = groups.flatMap((g) => APPEARANCES.filter((a) => a.kind === g).map((a) => [a.id, `${a.label}`] as [string, string]));
  const sel = preselect.length ? preselect : [targets[0].id];
  const v = await formDialog('Appearance', [
    { key: 'target', label: 'Apply to', type: 'select', value: sel.length > 1 ? '__sel' : sel[0], options: [...(sel.length > 1 ? [['__sel', `${sel.length} selected`] as [string, string]] : []), ...targets.map((t) => [t.id, `${t.name} — ${appearanceById(t.current).label}`] as [string, string])] },
    { key: 'look', label: 'Material', type: 'select', value: targets.find((t) => t.id === sel[0])?.current ?? opts[0][0], options: [...opts, ['__default', 'Default (from the model / mass-properties material)']] },
  ], { ok: 'Apply', note: 'Used by the Realistic display mode and the photoreal render. Undo reverts.' });
  if (!v) return null;
  return { ids: v.target === '__sel' ? sel : [String(v.target)], look: v.look === '__default' ? null : String(v.look) };
}
export const DISPLAY_CYCLE: DisplayMode[] = ['shaded', 'edges', 'realistic'];
