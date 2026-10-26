/**
 * CPU check (no browser): every wood look under the default ("lite") lighting of the 3D view. For each look, builds the
 * view's procedural colour texture (textureSet), box-filters it to ~4 mm per pixel (a table top at about 1.7 m, what
 * mipmapping shows), shades it with the lite model (scripts/lib/liteShade: rig, camera key / rim, room environment at
 * WOOD_LITE_ENV, ACES) as a top and a front apron seen from the default framing, and reports colour, warmth and grain
 * contrast. Writes docs/images/wood-sanity.png (per look: texture · 4 mm view · lit top · lit apron).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import { APPEARANCES, type Appearance } from '../src/render/materials';
import { textureSet, TILE_M } from '../src/render/threeMaterials';
import { liteShading, norm, shadeSrgb, toLin, toSrgb, WOOD_LITE_ENV, type V } from './lib/liteShade';

const W = 512, H = 128;
const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
export function woodLit(a: Appearance, envScale = WOOD_LITE_ENV) {
  const [tw, th] = a.tileM ?? TILE_M.wood, BU = Math.max(1, Math.round(4 / ((tw * 1000) / W))), BV = Math.max(1, Math.round(4 / ((th * 1000) / H)));
  const t = textureSet(a, W, H), w = Math.floor(W / BU), h = Math.floor(H / BV), px: V[] = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const s = [0, 0, 0];
    for (let y = 0; y < BV; y++) for (let x = 0; x < BU; x++) { const k = ((j * BV + y) * W + i * BU + x) * 4; for (let c = 0; c < 3; c++) s[c] += toLin(t.color[k + c] / 255); }
    px.push(s.map((v) => v / (BU * BV)) as V);
  }
  const cam = norm([0.95, 0.55, 1.25]);
  const lit = (n: V) => {
    const sh = liteShading(n, cam, cam, { rough: a.roughness, specularIntensity: 0.55, clearcoat: a.clearcoat ?? 0, clearcoatRoughness: a.clearcoatRoughness ?? 0.3, envScale });
    const out = px.map((c) => shadeSrgb(c, sh)), L = out.map((c) => lum(c.map(toLin)));
    const mu = L.reduce((x, y) => x + y, 0) / L.length, sd = Math.sqrt(L.reduce((x, y) => x + (y - mu) ** 2, 0) / L.length);
    const rgb = [0, 1, 2].map((k) => toSrgb(out.reduce((x, c) => x + toLin(c[k]), 0) / out.length));
    return { rgb, warmth: (rgb[0] - rgb[2]) / rgb[0], L: lum(rgb), cv: sd / mu, out };
  };
  return { t, px, w, h, top: lit([0, 1, 0]), side: lit([0, 0, 1]) };
}
const woods = APPEARANCES.filter((a) => a.kind === 'wood' && a.wood);
// per look: lit-top limits in the default view — warm (not straw / grey), not washed out, grain visible after tone mapping
const LIMITS: Record<string, { warmth: number; maxL: number; cv: number; maxWarmth?: number; minL?: number; maxCv?: number }> = {
  'white-oak-flat': { warmth: 0.38, maxWarmth: 0.56, minL: 0.48, maxL: 0.64, cv: 0.07, maxCv: 0.16 }, 'white-oak-qs': { warmth: 0.5, maxL: 0.62, cv: 0.12 },
  maple: { warmth: 0.25, maxL: 0.8, cv: 0.03 }, walnut: { warmth: 0.3, maxL: 0.4, cv: 0.06 }, cherry: { warmth: 0.5, maxL: 0.6, cv: 0.06 },
};
const DEF = { warmth: 0.3, maxL: 0.7, cv: 0.04 };
const rows = woods.map((a) => ({ a, r: woodLit(a) }));
const S = 2, PW = W / 2, cv = createCanvas(10 + 4 * (PW + 8), rows.length * (H + 24) + 10), g = cv.getContext('2d');
g.fillStyle = '#0d0f12'; g.fillRect(0, 0, cv.width, cv.height); g.font = '12px sans-serif';
let fails = 0;
rows.forEach(({ a, r }, n) => {
  const y0 = n * (H + 24) + 22, lim = LIMITS[a.id] ?? DEF;
  const ok = r.top.warmth >= lim.warmth && r.top.warmth <= (lim.maxWarmth ?? 1) && r.top.L >= (lim.minL ?? 0) && r.top.L <= lim.maxL && r.top.cv >= lim.cv && r.top.cv <= (lim.maxCv ?? 9) && r.side.cv >= lim.cv * 0.8;
  if (!ok) fails++;
  const f = (v: number[]) => v.map((x) => x.toFixed(2)).join(',');
  console.log(`${ok ? 'ok  ' : 'FAIL'} wood ${a.id.padEnd(15)} lit top sRGB ${f(r.top.rgb)} warmth ${r.top.warmth.toFixed(2)} (${lim.warmth}–${lim.maxWarmth ?? 1}) L ${r.top.L.toFixed(2)} (${lim.minL ?? 0}–${lim.maxL}) grain ${r.top.cv.toFixed(3)} (≥ ${lim.cv}) · apron ${f(r.side.rgb)} grain ${r.side.cv.toFixed(3)}`);
  g.fillStyle = '#cfd8e3'; g.fillText(`${a.label} — texture · 4 mm/px · lit top · lit apron (default view, env × ${WOOD_LITE_ENV})`, 10, y0 - 6);
  const put = (data: Uint8ClampedArray | Uint8Array, w: number, h: number, slot: number, srcW: number) => {
    const c = createCanvas(w, h), cg = c.getContext('2d'), id = cg.createImageData(w, h); id.data.set(data); cg.putImageData(id, 0, 0);
    (g as unknown as { imageSmoothingEnabled: boolean }).imageSmoothingEnabled = false;
    g.drawImage(c, 0, 0, srcW, h, 10 + slot * (PW + 8), y0, PW, H);
  };
  put(r.t.color, W, H, 0, W / 2);
  const img = (px: V[], srgb: boolean) => { const d = new Uint8ClampedArray(px.length * 4); px.forEach((c, q) => { for (let k = 0; k < 3; k++) d[q * 4 + k] = (srgb ? c[k] : toSrgb(c[k])) * 255; d[q * 4 + 3] = 255; }); return d; };
  put(img(r.px, false), r.w, r.h, 1, r.w / 2); put(img(r.top.out, true), r.w, r.h, 2, r.w / 2); put(img(r.side.out, true), r.w, r.h, 3, r.w / 2);
});
void S;
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..'), out = resolve(repo, 'docs/images/wood-sanity.png');
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, cv.toBuffer('image/png'));
console.log(`${fails ? 'FAIL' : 'ok  '} wood looks under default lighting: ${rows.length - fails}/${rows.length} → ${out}`);
if (fails) process.exit(1);
