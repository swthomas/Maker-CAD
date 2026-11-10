/**
 * CPU-model previews (no browser / WebGL) of imported-part looks at true size: the view's procedural textures
 * (textureSet, same sizes and tiles as the 3D view), mip-filtered to the pixel footprint, shaded with the lite model of
 * the default view (scripts/lib/liteShade: rig, camera key / rim, room environment, clearcoat, ACES) for each face's
 * normal seen from the default framing direction.
 *   docs/images/looks-table.png  — dining table (Bench 1b2 "dining-table-stone"): Nero top, oak apron with its stone
 *                                   inlay strip, an oak leg (straight grain), at 3 mm/px, plus 1:1 crops (0.5 mm/px)
 *   docs/images/looks-linen.png  — linen cushion: seat top and front at 2 mm/px and a 0.25 mm/px close-up
 * (copper legs: scripts/copper-sanity.mts → docs/images/copper-front-legs.png, copper-leg-angle-*.png)
 * Sheen and the roughness / bump maps are not modelled (flat shading per face); it checks colour, value range and scale.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openSanityOut } from './lib/sanityOut';
import { createCanvas } from '@napi-rs/canvas';
import { appearanceById, lookForPart, type Appearance } from '../src/render/materials';
import { textureSet, TEX, TILE_M } from '../src/render/texGen';
import { liteShading, norm, shadeSrgb, toLin, WOOD_LITE_ENV, type V } from './lib/liteShade';
import { STONE_LITE_ENV } from '../src/render/liteLights';

type Mip = { w: number; h: number; d: Float32Array }[];
const texCache = new Map<string, { mips: Mip; tile: [number, number] }>();
function tex(a: Appearance) {
  const hit = texCache.get(a.id); if (hit) return hit;
  const tile = a.tileM ?? TILE_M[a.kind] ?? [0.2, 0.2];
  const [w, h] = tile[0] === tile[1] ? (a.vein || a.kind === 'fabric' ? [512, 512] : [256, 256]) : [TEX.w, TEX.h];
  const t = textureSet(a, w, h), d = new Float32Array(w * h * 3);
  for (let k = 0; k < w * h; k++) for (let c = 0; c < 3; c++) d[k * 3 + c] = toLin(t.color[k * 4 + c] / 255);
  const mips: Mip = [{ w, h, d }];
  while (mips.at(-1)!.w > 1 && mips.at(-1)!.h > 1) {
    const p = mips.at(-1)!, nw = p.w >> 1, nh = p.h >> 1, nd = new Float32Array(nw * nh * 3);
    for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) for (let c = 0; c < 3; c++) nd[(j * nw + i) * 3 + c] = (p.d[(2 * j * p.w + 2 * i) * 3 + c] + p.d[(2 * j * p.w + 2 * i + 1) * 3 + c] + p.d[((2 * j + 1) * p.w + 2 * i) * 3 + c] + p.d[((2 * j + 1) * p.w + 2 * i + 1) * 3 + c]) / 4;
    mips.push({ w: nw, h: nh, d: nd });
  }
  const r = { mips, tile: tile as [number, number] }; texCache.set(a.id, r); return r;
}
/** linear albedo at (u, v) mm on a face, filtered for a pixel of `mmPx` */
function albedo(a: Appearance, u: number, v: number, mmPx: number): V {
  const { mips, tile } = tex(a), texel = (tile[0] * 1000) / mips[0].w;
  const L = Math.max(0, Math.min(mips.length - 1, Math.round(Math.log2(Math.max(1, mmPx / texel))))), m = mips[L];
  const x = ((((u / (tile[0] * 1000)) % 1) + 1) % 1) * m.w, y = ((((v / (tile[1] * 1000)) % 1) + 1) % 1) * m.h;
  const k = (Math.floor(y) % m.h) * m.w + (Math.floor(x) % m.w);
  return [m.d[k * 3], m.d[k * 3 + 1], m.d[k * 3 + 2]];
}
const cam = norm([0.95, 0.55, 1.25]);
const envScale = (a: Appearance) => (a.kind === 'wood' ? WOOD_LITE_ENV : a.vein ? STONE_LITE_ENV : 1);
const shade = (a: Appearance, n: V) => liteShading(n, cam, cam, { rough: a.roughness, specularIntensity: a.kind === 'wood' ? 0.55 : a.kind === 'fabric' ? 0.4 : 1, clearcoat: a.clearcoat ?? 0, clearcoatRoughness: a.clearcoatRoughness ?? 0.3, envScale: envScale(a) });
/** one face (along × across mm, u along) → RGBA at mmPx; `inlay` paints a second look in a centred band */
function face(look: string, alongMm: number, acrossMm: number, n: V, mmPx: number, inlay?: { look: string; along: number; across: number }) {
  const W = Math.max(1, Math.round(alongMm / mmPx)), H = Math.max(1, Math.round(acrossMm / mmPx)), px = new Uint8ClampedArray(W * H * 4);
  const A = appearanceById(look), sh = shade(A, n), I = inlay ? appearanceById(inlay.look) : null, shI = I ? shade(I, n) : null;
  const stat = { L: [] as number[], rgb: [0, 0, 0] };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = (i + 0.5) * mmPx, v = (j + 0.5) * mmPx;
    const inI = I && inlay && Math.abs(u - alongMm / 2) < inlay.along / 2 && Math.abs(v - acrossMm / 2) < inlay.across / 2;
    const c = inI ? shadeSrgb(albedo(I!, u, v, mmPx), shI!) : shadeSrgb(albedo(A, u, v, mmPx), sh);
    const k = (j * W + i) * 4; px[k] = c[0] * 255; px[k + 1] = c[1] * 255; px[k + 2] = c[2] * 255; px[k + 3] = 255;
    if (!inI) { stat.L.push(0.2126 * toLin(c[0]) + 0.7152 * toLin(c[1]) + 0.0722 * toLin(c[2])); c.forEach((x, q) => (stat.rgb[q] += x)); }
  }
  const nL = stat.L.length, mean = stat.L.reduce((x, y) => x + y, 0) / nL;
  return { W, H, px, mean, rgb: stat.rgb.map((x) => x / nL), cv: Math.sqrt(stat.L.reduce((x, y) => x + (y - mean) ** 2, 0) / nL) / mean };
}
type F = ReturnType<typeof face>;
const { outRoot } = openSanityOut('maker-cad-looks-');

function sheet(file: string, title: string, items: { f: F; label: string; x: number; y: number }[], W: number, H: number) {
  const cv = createCanvas(W, H), g = cv.getContext('2d');
  g.fillStyle = '#0d0f12'; g.fillRect(0, 0, W, H); g.fillStyle = '#cfd8e3'; g.font = '13px sans-serif'; g.fillText(title, 10, 18); g.font = '11px sans-serif';
  for (const it of items) {
    const c = createCanvas(it.f.W, it.f.H), cg = c.getContext('2d'), id = cg.createImageData(it.f.W, it.f.H); id.data.set(it.f.px); cg.putImageData(id, 0, 0);
    g.drawImage(c, it.x, it.y); g.fillStyle = '#cfd8e3'; g.fillText(it.label, it.x, it.y - 4);
  }
  const out = resolve(outRoot, file.replace(/^docs\/images\//, ''));
  writeFileSync(out, cv.toBuffer('image/png'));
  return out;
}
const fmt = (f: F) => `sRGB ${f.rgb.map((x) => x.toFixed(2)).join(',')} · grain/vein contrast ${f.cv.toFixed(2)}`;
let fails = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };

// ——— dining table: top-stone 1981 × 1016, apron 1753 × 102 with a 1703 × 62 stone inlay, leg 64 × 724 ———
const oak = 'white-oak-flat', leg = lookForPart(oak, { width: 64, height: 724, depth: 64 });
const top = face('marble-nero', 1981, 1016, [0, 1, 0], 3), apron = face(oak, 1753, 102, [0, 0, 1], 3, { look: 'marble-nero', along: 1703, across: 62 });
const legF = face(leg, 724, 64, [0, 0, 1], 3), topC = face('marble-nero', 300, 150, [0, 1, 0], 0.5), apronC = face(oak, 300, 102, [0, 0, 1], 0.5, { look: 'marble-nero', along: 600, across: 62 });
const oakTopC = face(oak, 300, 150, [0, 1, 0], 0.5), legC = face(leg, 300, 64, [0, 0, 1], 0.5);
const tOut = sheet('docs/images/looks-table.png', 'Dining table looks, CPU lite model, default view direction — 3 mm/px (true scale) and 1:1 crops at 0.5 mm/px', [
  { f: top, label: 'top: Nero Marquina 1981 × 1016 (from above)', x: 10, y: 40 },
  { f: apron, label: 'front apron: white oak, plain-sawn, with the 1703 × 62 Nero inlay', x: 10, y: 40 + top.H + 22 },
  { f: legF, label: `leg 64 × 724, ${leg} (lying on its side)`, x: 10, y: 40 + top.H + 22 + apron.H + 22 },
  { f: topC, label: 'Nero 300 × 150 @ 0.5 mm/px', x: 700, y: 40 },
  { f: oakTopC, label: 'oak top face (cathedral) @ 0.5 mm/px', x: 700, y: 40 + topC.H + 22 },
  { f: apronC, label: 'apron + inlay @ 0.5 mm/px', x: 700, y: 40 + topC.H + oakTopC.H + 44 },
  { f: legC, label: 'leg (straight grain) @ 0.5 mm/px', x: 700, y: 40 + topC.H + oakTopC.H + apronC.H + 66 },
], 1320, 40 + Math.max(top.H + apron.H + legF.H + 66, topC.H + oakTopC.H + apronC.H + legC.H + 88) + 10);
console.log(`top (Nero, lit): ${fmt(top)} · apron (oak): ${fmt(apron)} · leg: ${fmt(legF)}`);
const L = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], warmth = (c: number[]) => (c[0] - c[2]) / c[0];
check(L(top.rgb) < 0.2 && top.cv > 0.1, `Nero top reads near-black with visible veins (sRGB luminance ${L(top.rgb).toFixed(2)} < 0.2, contrast ${top.cv.toFixed(2)})`);
check(warmth(apron.rgb) < 0.58 && L(apron.rgb) > 0.38 && apron.cv > 0.05, `oak apron golden tan, not orange (warmth ${warmth(apron.rgb).toFixed(2)} < 0.58, luminance ${L(apron.rgb).toFixed(2)}, grain ${apron.cv.toFixed(2)})`);
{ // Gauge r45 #14: a wide case back drew ten small cathedrals across, repeating every 0.4 m
  const { WIDE_TILE_M } = await import('../src/render/materials'), { grainOffset } = await import('../src/render/threeMaterials');
  const back = lookForPart(oak, { width: 838, height: 1492, depth: 6 }), apronL = lookForPart(oak, { width: 1753, height: 150, depth: 25 });
  const o1 = grainOffset([838, 1492, 6]), o2 = grainOffset([343, 815, 19]), o3 = grainOffset([838, 1492, 6]);
  check(back.endsWith('~wide') && apronL === oak && leg.endsWith('~straight') && 838 / (WIDE_TILE_M[1] * 1000) < 2.5 && 1492 / (WIDE_TILE_M[0] * 1000) < 1.5,
    `wide cathedral panels draw the wide tile (${back}: ${(838 / (WIDE_TILE_M[1] * 1000)).toFixed(1)} boards across an 838 back, was 10.5), narrow parts unchanged (${apronL}, ${leg})`);
  check(o1[0] === o3[0] && o1[1] === o3[1] && Math.hypot(o1[0] - o2[0], o1[1] - o2[1]) > 0.01, `parts of different sizes start at different grain spots (${o1.map((v) => v.toFixed(3))} vs ${o2.map((v) => v.toFixed(3))})`);
}
{ // Gauge r38 #17 / r45: a case's interior had no shading in the default view
  const { aoBoxes, caseOcclusion } = await import('../src/render/liteAO');
  const bx = (min: number[], max: number[]) => ({ box: { min, max }, dims: max.map((v, i) => v - min[i]) });
  const cell = aoBoxes([bx([-419, 241, -215], [419, 1733, -209]), bx([-419, 860, -209], [419, 879, 185]), bx([-419, 1291, -209], [419, 1310, 185]),
    bx([-453, 259, -177], [-441, 1696, 166]), bx([441, 259, -177], [453, 1696, 166]), bx([-20, 500, 0], [20, 520, 4])]);
  const mid = caseOcclusion([0, 1085, -209], [0, 0, 1], cell), open = caseOcclusion([0, 1085, -209], [0, 0, 1], cell.slice(0, 1)), front = caseOcclusion([0, 1085, 400], [0, 0, 1], cell);
  check(cell.length === 5 && mid > 0.3 && mid < 0.8 && open === 0 && front === 0,
    `case AO: a shelf cell's back is ${(mid * 100).toFixed(0)} % occluded, a lone back panel 0, the front face of the case 0; a 40 mm block is no occluder (${cell.length} boxes)`);
}
{ // Gauge r37: end grain (a rail's end) reads darker than the long grain
  const T = await import('three'), { grainUV } = await import('../src/render/threeMaterials');
  const endOf = (w: number, h: number, d: number) => { const g = new T.BoxGeometry(w, h, d); grainUV(g); const e = g.getAttribute('endGrain'), n = g.getAttribute('normal'); let ends = 0, longs = 0;
    for (let i = 0; i < e.count; i++) if (Math.abs(n.getX(i)) > 0.99) ends += e.getX(i); else longs += e.getX(i); return [ends, longs]; };
  const [re, rl] = endOf(400, 40, 30), [pe] = endOf(300, 300, 20);
  check(re === 8 && rl === 0 && pe === 0, `end grain: a rail's two end faces carry endGrain (${re}/8 vertices), its long faces none (${rl}), a square panel none (${pe})`);
}
// ——— linen cushion (lounge seat): top 860 × 560, front 860 × 120 ———
const lt = face('fabric-linen', 860, 560, [0, 1, 0], 2), lf = face('fabric-linen', 860, 120, [0, 0, 1], 2), lc = face('fabric-linen', 60, 40, [0, 1, 0], 0.25);
const lOut = sheet('docs/images/looks-linen.png', 'Linen cushion, CPU lite model (no sheen) — 2 mm/px and a 0.25 mm/px close-up', [
  { f: lt, label: 'seat top 860 × 560', x: 10, y: 40 }, { f: lf, label: 'front 860 × 120', x: 10, y: 40 + lt.H + 22 }, { f: lc, label: 'close-up 60 × 40 mm', x: 460, y: 40 },
], 720, 40 + lt.H + lf.H + 40);
console.log(`linen top: ${fmt(lt)} · close-up: ${fmt(lc)}`);
check(lt.cv < 0.06 && lc.cv > lt.cv, `linen reads as soft even fabric at 2 mm/px (contrast ${lt.cv.toFixed(3)} < 0.06), weave only close up (${lc.cv.toFixed(3)})`);
console.log(`previews → ${tOut} · ${lOut}`);
if (fails) process.exit(1);
