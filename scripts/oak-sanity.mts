/**
 * CPU check (no browser): quartersawn white oak's grain must read at viewing distance. Builds the view's procedural
 * colour texture (textureSet) for the old look (pale tan, 26 × 5 mm fleck, no growth bands) and the current one, box-
 * filters both to ~4 mm per pixel (one screen pixel on a table top at about 1.7 m, what mipmapping shows), and compares
 * luminance contrast there. Writes docs/images/oak-sanity.png: full-res tile and the 4 mm view, old above, new below.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import { appearanceById, type Appearance } from '../src/render/materials';
import { textureSet, TILE_M } from '../src/render/threeMaterials';
import { liteShading, norm, shadeSrgb, WOOD_LITE_ENV, type V } from './lib/liteShade';

const now = appearanceById('white-oak-qs');
const old: Appearance = { ...now, color: '#a07646', wood: { light: '#b0844f', dark: '#5e3c1c', ringMm: 2.6, quartersawn: true, fleck: '#d2ae78', fleckAmount: 0.45, pores: 0.7, figure: 0.15 } };
const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toS = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const [tw, th] = TILE_M.wood, W = 512, H = 128, mmU = (tw * 1000) / W, mmV = (th * 1000) / H, BU = Math.round(4 / mmU), BV = Math.round(4 / mmV);
function analyse(a: Appearance) {
  const t = textureSet(a, W, H), w = Math.floor(W / BU), h = Math.floor(H / BV), small = new Uint8ClampedArray(w * h * 4), lum: number[] = [], linPx: V[] = [];
  let r = 0, g = 0, b = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const s = [0, 0, 0];
    for (let y = 0; y < BV; y++) for (let x = 0; x < BU; x++) { const k = ((j * BV + y) * W + i * BU + x) * 4; for (let c = 0; c < 3; c++) s[c] += lin(t.color[k + c]); }
    const m = s.map((v) => v / (BU * BV)), k = (j * w + i) * 4; linPx.push(m as V);
    m.forEach((v, c) => (small[k + c] = toS(v) * 255)); small[k + 3] = 255;
    lum.push(0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]); r += m[0]; g += m[1]; b += m[2];
  }
  const mean = lum.reduce((x, y) => x + y, 0) / lum.length, sd = Math.sqrt(lum.reduce((x, y) => x + (y - mean) ** 2, 0) / lum.length);
  // lit in the default view (CPU model of the lite shading): the table top seen at the default framing, and a front apron
  const cam = norm([0.95, 0.55, 1.25]), lit = (n: V) => {
    const sh = liteShading(n, cam, cam, { rough: a.roughness, specularIntensity: 0.55, clearcoat: a.clearcoat ?? 0, clearcoatRoughness: a.clearcoatRoughness ?? 0.3, envScale: WOOD_LITE_ENV });
    const px = linPx.map((c) => shadeSrgb(c, sh)), L = px.map((c) => 0.2126 * toLin(c[0]) + 0.7152 * toLin(c[1]) + 0.0722 * toLin(c[2]));
    const mu = L.reduce((x, y) => x + y, 0) / L.length, sdv = Math.sqrt(L.reduce((x, y) => x + (y - mu) ** 2, 0) / L.length);
    const mc = [0, 1, 2].map((k) => px.reduce((x, c) => x + c[k], 0) / px.length);
    const img = new Uint8ClampedArray(px.length * 4); px.forEach((c, q) => { img[q * 4] = c[0] * 255; img[q * 4 + 1] = c[1] * 255; img[q * 4 + 2] = c[2] * 255; img[q * 4 + 3] = 255; });
    return { cv: sdv / mu, rgb: mc, img };
  };
  return { t, small, w, h, mean, cv: sd / mean, rgb: [r, g, b].map((v) => toS(v / lum.length)), top: lit([0, 1, 0]), side: lit([0, 0, 1]) };
}
const A = analyse(old), B = analyse(now);
const scale = 2, cv = createCanvas(W * scale * 2 + 30, (H * scale + 40) * 2 + 10), g = cv.getContext('2d');
g.fillStyle = '#0d0f12'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#cfd8e3'; g.font = '12px sans-serif';
[[A, 'before: pale tan, no growth bands'], [B, `now: ${now.color}, bands ${now.wood!.bands}, fleck ${now.wood!.fleckMm!.join(' × ')} mm`]].forEach(([r, label], n) => {
  const R = r as typeof A, y0 = n * (H * scale + 50) + 20;
  g.fillText(`${label} — texture full res · 4 mm/px · lit top (default view) · lit apron`, 10, y0 - 6);
  const full = createCanvas(W, H), fg = full.getContext('2d'), id = fg.createImageData(W, H); id.data.set(R.t.color); fg.putImageData(id, 0, 0);
  g.drawImage(full, 0, 0, W / 2, H, 10, y0, W * scale / 2, H * scale);
  const sm = createCanvas(R.w, R.h), sg = sm.getContext('2d'), sid = sg.createImageData(R.w, R.h); sid.data.set(R.small); sg.putImageData(sid, 0, 0);
  (g as unknown as { imageSmoothingEnabled: boolean }).imageSmoothingEnabled = false;
  g.drawImage(sm, 0, 0, R.w / 2, R.h, 10 + W * scale / 2 + 10, y0, W * scale / 2 - 10, H * scale);
  [R.top, R.side].forEach((L, q) => { const c = createCanvas(R.w, R.h), cg = c.getContext('2d'), d = cg.createImageData(R.w, R.h); d.data.set(L.img); cg.putImageData(d, 0, 0); g.drawImage(c, 0, 0, R.w / 2, R.h, 10 + W * scale + 10 + q * (W * scale / 2 + 5), y0, W * scale / 2 - 5, H * scale); });
});
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..'), out = resolve(repo, 'docs/images/oak-sanity.png');
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, cv.toBuffer('image/png'));
const warm = (c: number[]) => c[0] - c[2];
const sat = (c: number[]) => (c[0] - c[2]) / c[0], Ltop = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
// lit in the default view: clearly warm (not straw), not washed out, and the grain still visible after tone mapping
const litOk = sat(B.top.rgb) >= 0.5 && Ltop(B.top.rgb) <= 0.62 && B.top.cv >= 0.12 && sat(B.side.rgb) >= 0.5 && B.side.cv >= 0.12;
console.log(`${litOk ? 'ok  ' : 'FAIL'} oak lit (default view): top sRGB ${B.top.rgb.map((v) => v.toFixed(2)).join(',')} (warmth ${sat(B.top.rgb).toFixed(2)}, contrast ${B.top.cv.toFixed(3)}) · apron ${B.side.rgb.map((v) => v.toFixed(2)).join(',')} (warmth ${sat(B.side.rgb).toFixed(2)}, contrast ${B.side.cv.toFixed(3)}) | before: top ${A.top.rgb.map((v) => v.toFixed(2)).join(',')} (warmth ${sat(A.top.rgb).toFixed(2)}, contrast ${A.top.cv.toFixed(3)})`);
const ok = litOk && B.cv >= 1.6 * A.cv && B.mean < A.mean && warm(B.rgb) > warm(A.rgb);
console.log(`${ok ? 'ok  ' : 'FAIL'} oak grain at 4 mm/px: contrast (sd/mean) ${A.cv.toFixed(3)} → ${B.cv.toFixed(3)} (${(B.cv / A.cv).toFixed(2)}×) · mean sRGB ${A.rgb.map((v) => v.toFixed(2)).join(',')} → ${B.rgb.map((v) => v.toFixed(2)).join(',')} (warmer, deeper) → ${out}`);
if (!ok) process.exit(1);
