/**
 * The depth rule's measurement (src/clipPlanes.ts resolvableSeparation), shared by scripts/test-gl-view.mts (headless-gl's
 * ANGLE) and scripts/test-gl-swiftshader.mts (SwiftShader): fartherWins on Gauge's r18d–r18f depthstep configurations
 * in 7 tilt bins up to 85°, worst of 3 seeds, at fov 30 on the view's canvas.
 */
import { fartherWins, type View } from './glView';
import { pixelMm, resolvableSeparation, DEPTH_RESOLVE_K } from '../../src/clipPlanes';

/** [near, far, z, name] — Gauge r18f's 17 (tools/depthstep3 ds3-conf) */
export const DEPTH_CONFIGS: [number, number, number, string][] = [
  [5, 2300, 2240, 'near 5 / z 2240'], [1, 2469, 2300, 'near 1 floor, far sleeve'], [1, 1000, 1000, 'near 1 / z 1000'],
  [4.916, 2377, 2000, 'S1 near 4.916 / z 2000'], [43.146, 896, 800, 'sofa h5 near 43.1 / z 800'], [360.058, 2107, 2000, 'near 360 / z 2000'],
  [4830, 8340, 8150, 'bed fitted back'], [4830, 8340, 6500, 'bed fitted middle'], [4830, 8340, 5000, 'bed fitted front'],
  [3055, 6366, 6200, 'rb1 fitted back'], [3055, 6366, 3300, 'rb1 fitted front'], [3784, 7186, 7000, 'sofa fitted back'],
  [3784, 7186, 5000, 'sofa fitted middle'], [20, 20000, 19000, 'near 20 / z 19000'], [4.196, 2377, 2300, 'S1 panels-cap near 4.196'],
  [1, 298, 290, 'graze floor near 1 / z 290'], [5, 4200, 4096, 'sleeve wall near 5 / z 4096'],
];
export const DEPTH_BINS: [number, number][] = [[0, 26], [26, 45], [45, 60], [60, 70], [70, 80], [80, 85], [84, 85]];
export const DEPTH_SEEDS = [11, 23, 37];
export const DEPTH_FOV = 30;
const rad = (d: number) => (d * Math.PI) / 180;
export type Row = { at: string; w: number };
/** the rule as stated, and two weakened forms: no snap term (`nosnap`), no slope term (`flat`: neither) */
export type RuleForm = 'rule' | 'nosnap' | 'flat';
export function gapOf(form: RuleForm, z: number, near: number, px: number): (th: number) => number {
  if (form === 'flat') return () => (DEPTH_RESOLVE_K * z * z) / (near * 2 ** 24);
  if (form === 'nosnap') return (th) => resolvableSeparation(z, near, th);
  return (th) => resolvableSeparation(z, near, th, px);
}
export function sweep(V: View, form: RuleForm, bins: [number, number][] = DEPTH_BINS, configs = DEPTH_CONFIGS): Row[] {
  const out: Row[] = [];
  for (const [n, f, z, name] of configs) {
    const px = pixelMm(z, DEPTH_FOV, V.H), gap = gapOf(form, z, n, px);
    for (const b of bins) out.push({ at: `${name} ${b[0]}–${b[1]}°`, w: Math.max(...DEPTH_SEEDS.map((sd) => fartherWins(V, n, f, z, gap, DEPTH_FOV, [rad(b[0]), rad(b[1])], sd))) });
  }
  return out;
}
export const top = (l: Row[], k = 3) => [...l].sort((a, b) => b.w - a.w).slice(0, k).map((x) => `${(100 * x.w).toFixed(2)} % at ${x.at}`).join('; ');
