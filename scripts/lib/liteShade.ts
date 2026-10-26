/**
 * CPU approximation of the 3D view's default ("lite") shading for a dielectric look: the dimmed view rig (viewLights ×
 * LITE_RIG_SCALE), the camera-relative key / rim (LITE_LIGHTS), a RoomEnvironment-like environment at
 * LITE_ENV_INTENSITY (diffuse + split-sum specular with three's DFG approximation, specularIntensity, clearcoat), then
 * three's exact ACESFilmic and sRGB. For tests only (no browser / WebGL); the environment is approximate.
 */
import { LIGHTS } from '../../src/viewLights';
import { neutralTone, LITE_ENV_INTENSITY, LITE_LIGHTS, WOOD_LITE_ENV } from '../../src/render/liteLights';
export { WOOD_LITE_ENV };
export type V = [number, number, number];
const RIG = 0.65; // extrudeView LITE_RIG_SCALE
export const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const hexLin = (h: number): V => [16, 8, 0].map((s) => { const c = ((h >> s) & 255) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as V;
export const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
export const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** RoomEnvironment-like radiance (grey room, bright ceiling panels, side windows), blurred by roughness */
export const envRad = (d: V, rough: number): number => {
  const soft = 1 + rough * 6;
  const ceil = Math.max(0, d[1]) ** (8 / soft) * 6, win = Math.max(0, dot(d, norm([-1, 0.3, 0.2]))) ** (24 / soft) * 9, win2 = Math.max(0, dot(d, norm([0.8, 0.4, -0.6]))) ** (24 / soft) * 5;
  return 0.35 + ceil + win + win2;
};
export const dfg = (nv: number, r: number): [number, number] => { const c0 = [-1, -0.0275, -0.572, 0.022], c1 = [1, 0.0425, 1.04, -0.04]; const rr = c0.map((c, i) => r * c + c1[i]); const a004 = Math.min(rr[0] * rr[0], 2 ** (-9.28 * nv)) * rr[0] + rr[1]; return [a004 * -1.04 + rr[2], a004 * 1.04 + rr[3]]; };
export const acesRGB = (c: V): V => {
  const x = c.map((v) => v / 0.6) as V;
  const i: V = [0.59719 * x[0] + 0.35458 * x[1] + 0.04823 * x[2], 0.076 * x[0] + 0.90834 * x[1] + 0.01566 * x[2], 0.0284 * x[0] + 0.13383 * x[1] + 0.83777 * x[2]];
  const f = i.map((v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081)) as V;
  const o: V = [1.60475 * f[0] - 0.53108 * f[1] - 0.07367 * f[2], -0.10208 * f[0] + 1.10813 * f[1] - 0.00605 * f[2], -0.00327 * f[0] - 0.07276 * f[1] + 1.07602 * f[2]];
  return o.map((v) => Math.min(1, Math.max(0, v))) as V;
};
/** cosine-weighted mean radiance of the environment over the hemisphere round n (= irradiance / π) */
const SPHERE: V[] = Array.from({ length: 1024 }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / 1024, r = Math.sqrt(1 - y * y), ph = i * 2.399963; return [r * Math.cos(ph), y, r * Math.sin(ph)]; });
export function envIrradiance(n: V): number { let s = 0, w = 0; for (const d of SPHERE) { const c = dot(n, d); if (c > 0) { s += envRad(d, 0) * c; w += c; } } return s / w; }
export interface Shading { diffuseE: V; specular: V }
/** irradiance (already × 1/π, so out = albedo × diffuseE) and the white specular term, for surface normal n seen from
 * direction v (towards the camera), camera orbit direction camDir */
export function liteShading(n: V, v: V, camDir: V, o: { rough: number; specularIntensity: number; clearcoat: number; clearcoatRoughness: number; envScale?: number }): Shading {
  const ENV = LITE_ENV_INTENSITY * (o.envScale ?? 1);
  const fwd = norm([-camDir[0], -camDir[1], -camDir[2]]), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd);
  const camSpace = (off: number[]): V => norm([right[0] * off[0] + up[0] * off[1] - fwd[0] * off[2], right[1] * off[0] + up[1] * off[1] - fwd[1] * off[2], right[2] * off[0] + up[2] * off[1] - fwd[2] * off[2]]);
  let E: V = [0, 0, 0];
  const addDir = (dir: V, col: V, I: number) => { const c = Math.max(0, dot(n, dir)); E = E.map((e, k) => e + (col[k] * I * c) / Math.PI) as V; };
  for (const l of LIGHTS) {
    if (l.kind === 'hemi') { const t = 0.5 * n[1] + 0.5, s = hexLin(l.sky!), g = hexLin(l.ground!); E = E.map((e, k) => e + ((g[k] + (s[k] - g[k]) * t) * l.intensity * RIG) / Math.PI) as V; }
    else addDir(norm(l.pos!), hexLin(l.color!), l.intensity * RIG);
  }
  for (const k of ['key', 'rim'] as const) addDir(camSpace(LITE_LIGHTS[k].offset), hexLin(LITE_LIGHTS[k].color), LITE_LIGHTS[k].intensity);
  const envD = envIrradiance(n) * ENV; E = E.map((e) => e + envD) as V;
  const nv = Math.max(1e-4, dot(n, v)), r: V = norm([2 * nv * n[0] - v[0], 2 * nv * n[1] - v[1], 2 * nv * n[2] - v[2]]);
  const [A, B] = dfg(nv, o.rough), [Ac, Bc] = dfg(nv, o.clearcoatRoughness);
  const spec = (0.04 * o.specularIntensity * A + o.specularIntensity * B) * envRad(r, o.rough) * ENV + o.clearcoat * (0.04 * Ac + Bc) * envRad(r, o.clearcoatRoughness) * ENV;
  return { diffuseE: E, specular: [spec, spec, spec] };
}
/** final sRGB of a texel (sRGB bytes) under a shading */
export function shadeSrgb(albedoLin: V, s: Shading): V { return neutralTone(albedoLin.map((a, k) => a * s.diffuseE[k] + s.specular[k]) as V).map(toSrgb) as V; }
