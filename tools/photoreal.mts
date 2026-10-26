/**
 * Photoreal showcase of the paneled recliner (rev 7-P) via Blender / Cycles → media-dev/photoreal/ (never media/).
 *   npx tsx tools/photoreal.mts glb                  → media-dev/photoreal/recliner-7p.glb (+ recline animation)
 *   npx tsx tools/photoreal.mts still <camera> [samples] [W H] [lighting] [fstop]
 *   npx tsx tools/photoreal.mts recline [frames] [samples] [W H]
 *   npx tsx tools/photoreal.mts turntable [frames] [samples] [W H]
 *   npx tsx tools/photoreal.mts dry                  → builds the Blender scene + a 1-sample thumbnail (smoke test)
 * Read-only on the model: it only calls posePaneled / renderParts / partGeometry.
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVER_MAX_DEG } from '../src/recliner.ts';
import { posePaneled, renderParts } from '../src/recliner-paneled.ts';
import { partGeometry } from '../src/exportMesh.ts';
import { chairItems, partMatrixOf, prepareItem, type PosedLike } from '../src/render/renderScene.ts';
import { writeGLB } from '../src/render/gltf.ts';
import { RenderQueue, machine } from '../scripts/lib/renderJobs.ts';
import type { CameraPreset, LightingPreset, RenderSettings } from '../src/render/job.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(repo, 'media-dev/photoreal');
mkdirSync(out, { recursive: true });
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
/** Lever angle per frame: hold upright, recline (eased), hold reclined. */
export function reclineCurve(frames: number): number[] {
  const hold0 = Math.round(frames * 0.15), hold1 = Math.round(frames * 0.2), move = frames - hold0 - hold1;
  return Array.from({ length: frames }, (_, k) => LEVER_MAX_DEG * (k < hold0 ? 0 : k >= hold0 + move ? 1 : ease((k - hold0) / Math.max(1, move - 1))));
}
export const CLOSEUP_IDS = ['side-stone-r', 'lever-stub', 'lever-knob-p', 'lever-escutcheon', 'lever-brush-in', 'lever-brush-out'];
function sceneGLB(animFrames = 0): Uint8Array {
  const parts = renderParts(posePaneled(0)) as unknown as PosedLike[];
  const items = chairItems(parts, (p) => partGeometry(p as never)).map(prepareItem);
  const animation = animFrames > 1 ? { name: 'recline', fps: 24, frames: reclineCurve(animFrames).map((deg) => new Map((renderParts(posePaneled(deg)) as unknown as PosedLike[]).map((p) => [p.id, partMatrixOf(p)]))) } : undefined;
  return writeGLB(items, { scene: 'Mission recliner, paneled (rev 7-P)', animation });
}
async function run(glb: Uint8Array, s: Partial<RenderSettings>): Promise<void> {
  const q = new RenderQueue();
  const j = q.submit(glb, s);
  console.log(`job ${j.id} → ${q.jobDir(j.id)} (${machine()})`);
  let last = '';
  const t = setInterval(() => { const x = q.get(j.id)!; const l = `${x.state} ${(x.progress * 100).toFixed(0)}% frame ${x.frame}/${x.frames} sample ${x.sample}/${x.samples} ${x.phase}`; if (l !== last) { console.log(l); last = l; } }, 5000);
  const r = await q.wait(j.id);
  clearInterval(t);
  if (r.state !== 'done') { console.error(r.error ?? r.state, '\n', r.log.join('\n')); process.exit(1); }
  for (const o of r.outputs) if (!o.startsWith('frames/')) copyFileSync(join(q.jobDir(j.id), o), join(out, o.replace(/^.*\//, '')));
  console.log(`done in ${(r.elapsedMs / 1000).toFixed(1)} s · ${r.timing?.samples} samples · ${r.timing?.width}×${r.timing?.height} · ${r.outputs.join(', ')}`);
}

const [cmd = 'glb', ...a] = process.argv.slice(2);
if (cmd === 'glb') {
  const g = sceneGLB(96); writeFileSync(join(out, 'recliner-7p.glb'), g); console.log(`recliner-7p.glb ${(g.byteLength / 1e6).toFixed(1)} MB`);
} else if (cmd === 'dry') {
  await run(sceneGLB(0), { name: 'dry', samples: 1, width: 96, height: 60, denoise: false });
} else if (cmd === 'still') {
  const camera = (a[0] ?? 'front-three-quarter') as CameraPreset;
  const close = camera === 'closeup';
  await run(sceneGLB(0), { name: `recliner-7p-${camera}`, mode: 'still', camera, samples: +(a[1] ?? 160), width: +(a[2] ?? 1800), height: +(a[3] ?? 1200), lighting: (a[4] ?? 'studio') as LightingPreset,
    fstop: +(a[5] ?? (close ? 2.8 : 8)), focusIds: close ? CLOSEUP_IDS : [] });
} else if (cmd === 'recline' || cmd === 'turntable') {
  const frames = +(a[0] ?? 96);
  await run(sceneGLB(cmd === 'recline' ? frames : 0), { name: `recliner-7p-${cmd}`, mode: cmd === 'recline' ? 'animation' : 'turntable', camera: cmd === 'recline' ? 'side' : 'front-three-quarter', frames, samples: +(a[1] ?? 32), width: +(a[2] ?? 960), height: +(a[3] ?? 600), fstop: 0, lighting: 'studio' });
}
