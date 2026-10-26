/**
 * CPU sanity check (no browser, no WebGL): ray-marches one copper leg (a rounded box with the view's bevelRadius) and
 * shades it with three's physical BRDF (GGX + Smith + Schlick, split-sum environment) under the default view's lights:
 * the camera-relative key and rim (LITE_LIGHTS), the dimmed rig, a RoomEnvironment-like environment at
 * LITE_ENV_INTENSITY × METAL_LITE_ENV, then three's exact ACESFilmic (exposure / 0.6, RRT+ODT fit, AP1 matrices) and sRGB.
 * Left: before (the 1:22 build: #f2a07a, dark two-ring studio ×1.35 — read as stained wood), right: now (copper F0
 * linear (0.955, 0.64, 0.54), light-grey softbox studio ×1.0). Writes docs/images/copper-sanity.png (@napi-rs/canvas) and asserts
 * the right panel has a real highlight, reads bright (median luminance) and salmon-pink (R > G > B, R − B in range).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import { appearanceById } from '../src/render/materials';
import { neutralTone, bevelRadius, LITE_ENV_INTENSITY, LITE_LIGHTS, METAL_LITE_ENV, METAL_STUDIO, metalEnvYaw, metalStudioRadiance } from '../src/render/liteLights';
import * as THREE from 'three';
import { BEVEL_SEGMENTS, PARTS_FIT_MARGIN, PARTS_VIEW_DIR } from '../src/extrudeView';
import { framePose } from '../src/viewMath';

type V = [number, number, number];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k], dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V): V => mul(a, 1 / Math.hypot(...a)), cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const reflect = (i: V, n: V): V => sub(i, mul(n, 2 * dot(i, n)));
const lin = (hex: string): V => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as V;
const hexLin = (h: number): V => lin(`#${h.toString(16).padStart(6, '0')}`);

// the leg: 32 × 240 × 32 mm, as on the lounge file
const D = { width: 32, height: 240, depth: 32 }, R = bevelRadius(D), half: V = [D.width / 2, D.height / 2, D.depth / 2];
const boxSdf = (p: V, h: V, r: number) => { const q = [Math.abs(p[0]) - h[0] + r, Math.abs(p[1]) - h[1] + r, Math.abs(p[2]) - h[2] + r]; return Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(q[0], q[1], q[2]), 0) - r; };
type Leg = { c: V; h: V };
let LEGS: Leg[] = [{ c: [0, 0, 0], h: half }];
const sdf = (p: V, r: number) => { let d = Infinity; for (const L of LEGS) d = Math.min(d, boxSdf(sub(p, L.c), L.h, r)); return d; };
const legOf = (p: V) => { let best = 0, bd = Infinity; LEGS.forEach((L, i) => { const d = boxSdf(sub(p, L.c), L.h, R); if (d < bd) { bd = d; best = i; } }); return best; };
// RoomEnvironment-like radiance: grey room, bright ceiling panels and a side window (what PMREM'd RoomEnvironment holds)
const envRad = (d: V, rough: number): number => {
  const soft = 1 + rough * 6;
  const ceil = Math.max(0, d[1]) ** (8 / soft) * 6, win = Math.max(0, dot(d, norm([-1, 0.3, 0.2]))) ** (24 / soft) * 9, win2 = Math.max(0, dot(d, norm([0.8, 0.4, -0.6]))) ** (24 / soft) * 5;
  return 0.35 + ceil + win + win2;
};
// three's analytic DFG approximation (EnvironmentBRDF / Karis)
const dfg = (nv: number, r: number): [number, number] => { const c0 = [-1, -0.0275, -0.572, 0.022], c1 = [1, 0.0425, 1.04, -0.04]; const rr = [r * c0[0] + c1[0], r * c0[1] + c1[1], r * c0[2] + c1[2], r * c0[3] + c1[3]]; const a004 = Math.min(rr[0] * rr[0], 2 ** (-9.28 * nv)) * rr[0] + rr[1]; return [a004 * -1.04 + rr[2], a004 * 1.04 + rr[3]]; };
const ggx = (n: V, l: V, v: V, rough: number, f0: V): V => {
  const h = norm(add(l, v)), nl = Math.max(dot(n, l), 0), nv = Math.max(dot(n, v), 1e-4), nh = Math.max(dot(n, h), 0), vh = Math.max(dot(v, h), 0);
  const a = rough * rough, a2 = a * a, dd = nh * nh * (a2 - 1) + 1, Dd = a2 / (Math.PI * dd * dd);
  const gv = nl * Math.sqrt(nv * nv * (1 - a2) + a2), gl = nv * Math.sqrt(nl * nl * (1 - a2) + a2), Vis = 0.5 / Math.max(gv + gl, 1e-6);
  const fw = (1 - vh) ** 5; return f0.map((f) => (f + (1 - f) * fw) * Vis * Dd) as V;
};
// the studio of the 1:22 build (dark base, two narrow rings) — for the "before" panel
const oldStudio = (d: V): number => {
  const len = Math.hypot(...d) || 1, y = d[1] / len, elev = (Math.asin(Math.max(-1, Math.min(1, y))) * 180) / Math.PI, az = Math.atan2(d[2], d[0]);
  let r = y < 0 ? 0.05 + 0.09 * (1 + y) ** 6 : 0.14 + 0.08 * y;
  for (const [e, h, rad] of [[-14, 2.5, 9], [16, 3, 8]]) { const t = Math.abs(elev - e) / h; if (t < 1.4) r += rad * (t < 1 ? 1 : (1.4 - t) / 0.4) * (0.55 + 0.45 * Math.cos(az * 2 + e)); }
  const top = 90 - elev; if (top < 20) r += 6 * (1 - (top / 20) ** 4);
  return r;
};
const srgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

// PMREM-like prefilter of the studio: average over a GGX lobe around the reflection direction (fixed sample set)
const SAMPLES = Array.from({ length: 48 }, (_, i) => { const a = (i + 0.5) / 48, b = (i * 0.618034) % 1; return [a, b]; });
const studioPrefiltered = (r: V, rough: number, rad: (d: V) => number = metalStudioRadiance): number => {
  const a = rough * rough, t = Math.abs(r[1]) < 0.9 ? [0, 1, 0] as V : [1, 0, 0] as V, bx = norm(cross(t, r)), by = cross(r, bx);
  let s = 0, w = 0;
  for (const [u1, u2] of SAMPLES) {
    const ct = Math.sqrt((1 - u1) / (1 + (a * a - 1) * u1)), st = Math.sqrt(1 - ct * ct), ph = 2 * Math.PI * u2;
    const h = norm(add(add(mul(bx, st * Math.cos(ph)), mul(by, st * Math.sin(ph))), mul(r, ct)));
    const l = reflect(mul(r, -1), h), nl = dot(r, l); if (nl <= 0) continue;
    s += rad(l) * nl; w += nl;
  }
  return w ? s / w : rad(r);
};
const copper = appearanceById('copper');
type Face = 'x' | 'z' | 'top' | 'edge';
type LegStat = { faces: Record<Face, number[]>; faceRgb: Record<Face, V[]> };
function render(o: { rough: number; envK: number; spec: boolean; bevel: number; studio?: (d: V) => number; color?: string; yawDeg?: number; aniso?: number; cam?: { pos: V; look: V; orbit: V; fovDeg: number } }, W: number, H: number): { px: Uint8ClampedArray; lum: number[]; rgb: V[]; faces: Record<Face, number[]>; faceRgb: Record<Face, V[]>; legs: LegStat[]; along: number } {
  // camera: the view's default orbit direction, looking at the leg's upper half
  // yawDeg: the camera orbited about the leg's axis from the default 3/4 direction; the metal studio turns with it
  // (envMapRotation.y = metalEnvYaw, looked up at R_y(rot)ᵀ · r, as in three's envmap_physical_pars_fragment)
  const yw = ((o.yawDeg ?? 0) * Math.PI) / 180, v0 = norm(METAL_STUDIO.viewDir);
  const camDir: V = [v0[0] * Math.cos(yw) + v0[2] * Math.sin(yw), v0[1], -v0[0] * Math.sin(yw) + v0[2] * Math.cos(yw)];
  const target: V = o.cam?.look ?? [0, 20, 0], camPos = o.cam?.pos ?? add(target, mul(camDir, 520)), rot = metalEnvYaw(o.cam ? sub(o.cam.pos, o.cam.orbit) : camDir);
  const legs: LegStat[] = LEGS.map(() => ({ faces: { x: [], z: [], top: [], edge: [] }, faceRgb: { x: [], z: [], top: [], edge: [] } }));
  const envLook = (r: V): V => [r[0] * Math.cos(rot) - r[2] * Math.sin(rot), r[1], r[0] * Math.sin(rot) + r[2] * Math.cos(rot)];
  const faces: Record<Face, number[]> = { x: [], z: [], top: [], edge: [] }, faceRgb: Record<Face, V[]> = { x: [], z: [], top: [], edge: [] };
  const fwd = norm(sub(target, camPos)), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd);
  const dist = Math.hypot(...sub(camPos, target));
  const camSpace = (off: V): V => norm(add(add(mul(right, off[0]), mul(up, off[1])), mul(mul(fwd, -1), off[2]))); // light direction (towards the light)
  const lights: { dir: V; rad: V }[] = [];
  if (o.spec) for (const k of ['key', 'rim'] as const) lights.push({ dir: camSpace(LITE_LIGHTS[k].offset), rad: mul(hexLin(LITE_LIGHTS[k].color), LITE_LIGHTS[k].intensity) });
  lights.push({ dir: norm([0.5, 1, 0.35]), rad: mul([1, 1, 1], 1.6 * 0.65) }, { dir: norm([-0.6, 0.4, -0.5]), rad: mul([1, 1, 1], 0.5 * 0.65) }); // viewLights rig × LITE_RIG_SCALE
  const runs: Record<'x' | 'z', [number, number][]> = { x: [], z: [] };
  const f0 = lin(o.color ?? copper.color), px = new Uint8ClampedArray(W * H * 4), lum: number[] = [], rgb: V[] = [];
  const fov = ((o.cam?.fovDeg ?? 40) * Math.PI) / 180, th = Math.tan(fov / 2) * (o.cam ? 1 : 0.55);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = ((x + 0.5) / W * 2 - 1) * th * (W / H), v = -((y + 0.5) / H * 2 - 1) * th;
    const rd = norm(add(fwd, add(mul(right, u), mul(up, v))));
    let t = dist - 200, hit = false, p: V = camPos;
    for (let i = 0; i < 400; i++) { p = add(camPos, mul(rd, t)); const d = sdf(p, o.bevel); if (d < 0.01) { hit = true; break; } t += d; if (t > dist + (o.cam ? 1500 : 400)) break; }
    const k = (y * W + x) * 4;
    if (!hit) { px[k] = 0x14; px[k + 1] = 0x17; px[k + 2] = 0x1b; px[k + 3] = 255; continue; }
    const e = 0.05, n = norm([sdf(add(p, [e, 0, 0]), o.bevel) - sdf(sub(p, [e, 0, 0]), o.bevel), sdf(add(p, [0, e, 0]), o.bevel) - sdf(sub(p, [0, e, 0]), o.bevel), sdf(add(p, [0, 0, e]), o.bevel) - sdf(sub(p, [0, 0, e]), o.bevel)]);
    const vv = mul(rd, -1), nv = Math.max(dot(n, vv), 1e-4);
    let c: V = [0, 0, 0];
    for (const L of lights) { const nl = Math.max(dot(n, L.dir), 0); if (nl > 0) c = add(c, ggx(n, L.dir, vv, o.rough, f0).map((s, i) => s * nl * L.rad[i]) as V); }
    // brushed (three's getIBLAnisotropyRadiance): tangent across the leg, bitangent along it (vertical on side faces);
    // the env lookup uses a normal bent towards the bitangent plane
    let nb = n;
    if (o.aniso && Math.abs(n[1]) < 0.9) {
      const bt = norm(sub([0, 1, 0], mul(n, n[1]))), bn0 = norm(cross(cross(bt, vv), bt));
      nb = norm(add(mul(bn0, 1 - (1 - o.aniso * (1 - o.rough)) ** 4), mul(n, (1 - o.aniso * (1 - o.rough)) ** 4)));
    }
    const [A, B] = dfg(nv, o.rough), env = o.studio ? studioPrefiltered(o.studio === metalStudioRadiance ? envLook(reflect(rd, nb)) : reflect(rd, nb), o.rough, o.studio) * o.envK : envRad(reflect(rd, n), o.rough) * LITE_ENV_INTENSITY * o.envK;
    c = add(c, f0.map((f) => (f * A + B) * env) as V);
    const out = neutralTone(c).map(srgb); // the default view's tone mapping (realisticView LITE_TONE) rgb.push(out as V);
    px[k] = out[0] * 255; px[k + 1] = out[1] * 255; px[k + 2] = out[2] * 255; px[k + 3] = 255;
    const L = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2]; lum.push(L);
    const f: Face = Math.abs(n[0]) > 0.995 ? 'x' : Math.abs(n[2]) > 0.995 ? 'z' : n[1] > 0.995 ? 'top' : 'edge';
    faces[f].push(L); faceRgb[f].push(out as V); if (f !== 'edge' && f !== 'top') runs[f].push([y, L]); const li = legOf(p); legs[li].faces[f].push(L); legs[li].faceRgb[f].push(out as V);
  }
  // along the length: mean luminance of the top quarter vs the bottom quarter of each side face
  const run = (r: [number, number][]) => { if (r.length < 8) return 0; const ys = r.map((q) => q[0]), lo = Math.min(...ys), hi = Math.max(...ys), q = (hi - lo) / 4; const m = (a: number, b: number) => { const v = r.filter((t) => t[0] >= a && t[0] <= b).map((t) => t[1]); return v.reduce((x, y) => x + y, 0) / Math.max(1, v.length); }; const t = m(lo, lo + q), b = m(hi - q, hi); return Math.max(t, b) / Math.max(1e-3, Math.min(t, b)); };
  return { px, lum, rgb, faces, faceRgb, legs, along: Math.max(run(runs.x), run(runs.z)) };
}
const W = 220, H = 420, ANGLES = [-20, 0, 20];
const before = render({ rough: 0.25, envK: 1.35, spec: true, bevel: R, studio: oldStudio, color: '#f2a07a' }, W, H);
const views = ANGLES.map((yawDeg) => render({ rough: copper.roughness, aniso: copper.anisotropy, envK: METAL_LITE_ENV, spec: true, bevel: R, studio: metalStudioRadiance, yawDeg }, W, H));
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(resolve(repo, 'docs/images'), { recursive: true });
const panel = (r: { px: Uint8ClampedArray }, label: string, file: string) => {
  const c = createCanvas(W + 20, H + 40), g = c.getContext('2d');
  g.fillStyle = '#0d0f12'; g.fillRect(0, 0, c.width, c.height);
  const id = g.createImageData(W, H); id.data.set(r.px); g.putImageData(id, 10, 30);
  g.fillStyle = '#cfd8e3'; g.font = '12px sans-serif'; g.fillText(label, 10, 20);
  const out = resolve(repo, file); writeFileSync(out, c.toBuffer('image/png')); return out;
};
const files = views.map((v, i) => panel(v, `copper, square 32 mm leg, yaw ${ANGLES[i] > 0 ? '+' : ''}${ANGLES[i]}°`, `docs/images/copper-leg-angle-${i + 1}.png`));
// combined sheet: before | the three angles
const cv = createCanvas(W * 4 + 50, H + 40), g = cv.getContext('2d');
g.fillStyle = '#0d0f12'; g.fillRect(0, 0, cv.width, cv.height);
for (const [i, r] of [before, ...views].entries()) { const id = g.createImageData(W, H); id.data.set(r.px); g.putImageData(id, 10 + i * (W + 10), 30); }
g.fillStyle = '#cfd8e3'; g.font = '12px sans-serif';
g.fillText('before (dark studio, #f2a07a)', 12, 20);
ANGLES.forEach((a, i) => g.fillText(`now, yaw ${a > 0 ? '+' : ''}${a}° (${copper.color}, r ${copper.roughness})`, 12 + (i + 1) * (W + 10), 20));
const sheet = resolve(repo, 'docs/images/copper-sanity.png'); writeFileSync(sheet, cv.toBuffer('image/png'));
// the lounge's two front legs (32 × 274 × 32 at x ±466.5, z 441) from the default framing (frameParts: the bounding
// sphere fitted in the ~360 × 470 px pane, along PARTS_VIEW_DIR), each rendered as a crop of that view (same eye,
// narrow field aimed at the leg = same view rays)
const orbit: V = [0, 432, 0];
const fit = framePose(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...orbit), new THREE.Vector3(965, 864, 914)), new THREE.Vector3(...PARTS_VIEW_DIR), 40, 360 / 470, PARTS_FIT_MARGIN);
const eye: V = [fit.position.x, fit.position.y, fit.position.z];
const front: Leg[] = [{ c: [-466.5, 137, 441], h: [16, 137, 16] }, { c: [466.5, 137, 441], h: [16, 137, 16] }];
const pair = front.map((leg) => { LEGS = [leg]; return render({ rough: copper.roughness, aniso: copper.anisotropy, envK: METAL_LITE_ENV, spec: true, bevel: R, studio: metalStudioRadiance, cam: { pos: eye, look: add(leg.c, [0, 40, 0]), orbit, fovDeg: 7 } }, W, H); });
LEGS = [{ c: [0, 0, 0], h: half }];
{
  const c = createCanvas(W * 2 + 30, H + 40), g2 = c.getContext('2d');
  g2.fillStyle = '#0d0f12'; g2.fillRect(0, 0, c.width, c.height);
  pair.forEach((r, i) => { const id = g2.createImageData(W, H); id.data.set(r.px); g2.putImageData(id, 10 + i * (W + 10), 30); });
  g2.fillStyle = '#cfd8e3'; g2.font = '12px sans-serif'; g2.fillText('front-left leg (default view)', 12, 20); g2.fillText('front-right leg (default view)', W + 22, 20);
  writeFileSync(resolve(repo, 'docs/images/copper-front-legs.png'), c.toBuffer('image/png'));
}
const med = (l: number[]) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
const pct = (l: number[], q: number) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : 0; };
const avg = (l: V[]) => l.reduce((a, c) => add(a, c), [0, 0, 0] as V).map((v) => v / Math.max(1, l.length)) as V;
const copperHue = (c: V) => c[0] > c[1] && c[1] > c[2] && c[0] - c[2] > 0.08;
// bright face: saturated copper-orange, not pale salmon ((R − B) / R ≥ 0.28); mid face: dark copper (lum 0.1–0.35)
const saturated = (c: V) => copperHue(c) && (c[0] - c[2]) / c[0] >= 0.28; // a grazing face whitens a little (Fresnel)
// dim face: a dark copper, never near-black. Oct 18 (real-GPU snapshots, media-dev/snaps c3/c5): a mid-grey fill (dim
// face ≥ 0.24) plus the bright strip behind the camera made both faces of a leg one flat orange — read as wood; the
// studio kept a light / dark split between the faces (the lit face > 2 × the dim one). Oct 19 (Gauge r8): that dim
// face — every camera-facing face — drew #542903, ΔE 4.9 from the walnut top: read as the wood edge. Now both faces are
// copper (the dim one a mid copper, lum ≥ 0.30), still not one flat value (lit ≥ 1.05 × dim, the edges brighter); the
// along-the-part gradient in the view comes from the finite studio sphere (liteLights.metalStudioProject), which this
// CPU model (an infinitely distant studio) doesn't draw
const DIM_MIN = 0.3, SPLIT = 1.05;
let allOk = true;
views.forEach((v, i) => {
  const fx = med(v.faces.x), fz = med(v.faces.z), [bright, mid] = fx >= fz ? ['x', 'z'] as const : ['z', 'x'] as const;
  const Lb = med(v.faces[bright]), Lm = med(v.faces[mid]), Lt = med(v.faces.top), Le = pct(v.faces.edge, 0.9);
  const cb = avg(v.faceRgb[bright]), cm = avg(v.faceRgb[mid]);
  const ok = Lb > 0.38 && Lm >= DIM_MIN && Lb >= SPLIT * Lm && Le > Lm * 1.3 && Le > 0.5 && /* Neutral × 0.88 (was ACES × 1: Lb > 0.5, Le > 0.6) */ saturated(cb) && copperHue(cm) && v.faces.edge.length > 200;
  allOk &&= ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'} yaw ${ANGLES[i]}°: bright face (${bright}) ${Lb.toFixed(2)} sRGB ${cb.map((c) => c.toFixed(2)).join(',')} · mid face (${mid}) ${Lm.toFixed(2)} sRGB ${cm.map((c) => c.toFixed(2)).join(',')} · top ${Lt.toFixed(2)} · edges p90 ${Le.toFixed(2)} (${v.faces.edge.length} px, bevel ${R} mm × ${BEVEL_SEGMENTS} seg in the view) → ${files[i]}`);
});
pair.forEach((v, i) => {
  const fx = med(v.faces.x), fz = med(v.faces.z), [bright, mid] = fx >= fz ? ['x', 'z'] as const : ['z', 'x'] as const;
  const Lb = med(v.faces[bright]), Lm = med(v.faces[mid]), cb = avg(v.faceRgb[bright]), cm = avg(v.faceRgb[mid]);
  // every visible face reads as copper: the dim one a mid copper (not dark brown), a little darker than the lit one
  const ok = Lm >= DIM_MIN && Lb >= SPLIT * Lm && saturated(cb) && copperHue(cm) && (cm[0] - cm[2]) / cm[0] >= 0.35;
  allOk &&= ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${i ? 'front-right' : 'front-left'} leg: lit face (${bright}) ${Lb.toFixed(2)} sRGB ${cb.map((c) => c.toFixed(2)).join(',')} · dim face (${mid}) ${Lm.toFixed(2)} sRGB ${cm.map((c) => c.toFixed(2)).join(',')}`);
});
// any yaw: the dimmer side face of the single leg never drops to near-black (8 yaws round the default)
const sweep = [-135, -90, -45, 45, 90, 135, 180].map((yawDeg) => { const v = render({ rough: copper.roughness, aniso: copper.anisotropy, envK: METAL_LITE_ENV, spec: true, bevel: R, studio: metalStudioRadiance, yawDeg }, 80, 150); return Math.min(med(v.faces.x), med(v.faces.z)); });
const sweepOk = sweep.every((l) => l >= DIM_MIN);
allOk &&= sweepOk;
const alongMin = Math.min(...pair.map((r) => r.along));
const ALONG_MIN = 1.02, alongOk = alongMin >= ALONG_MIN;
allOk &&= alongOk;
console.log(`${alongOk ? 'ok  ' : 'FAIL'} light-to-dark run along each front leg (default framing): top vs bottom quarter of a face ×${pair.map((r) => r.along.toFixed(2)).join(' / ×')} (≥ ×${ALONG_MIN})`);
console.log(`${sweepOk ? 'ok  ' : 'FAIL'} any yaw: dimmest side face ${Math.min(...sweep).toFixed(2)} (yaws −135…180: ${sweep.map((l) => l.toFixed(2)).join(' ')})`);
console.log(`sheet → ${sheet} · front legs → ${resolve(repo, 'docs/images/copper-front-legs.png')}`);
if (!allOk) process.exit(1);
