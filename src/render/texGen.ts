/**
 * Procedural texture generation (pure: no three.js, no DOM), shared by the main thread (node tests, fallback) and
 * texWorker.ts (the browser view builds textures off the main thread: 0.3–0.5 s per wood / stone look).
 */
import type { Appearance } from './materials';

/** Tile size of the procedural textures (metres along u × v). */
export const TILE_M: Record<string, [number, number]> = { wood: [0.4, 0.08], leather: [0.08, 0.08], fabric: [0.12, 0.12], stone: [0.3, 0.3], metal: [0.2, 0.05], plastic: [0.2, 0.2] };
export const TEX = { w: 512, h: 128 };

// small deterministic value noise (tileable on the texture grid)
function hash(x: number, y: number, s: number): number { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x: number, y: number, px: number, py: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (a: number, p: number) => ((a % p) + p) % p;
  const a = hash(m(xi, px), m(yi, py), s), b = hash(m(xi + 1, px), m(yi, py), s), c = hash(m(xi, px), m(yi + 1, py), s), d = hash(m(xi + 1, px), m(yi + 1, py), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** fBm on a periodic grid: (x, y) in 0–1 texture space, `fx`, `fy` base cells across the tile. */
export function fbm(x: number, y: number, fx: number, fy: number, oct = 4, seed = 1): number {
  let s = 0, amp = 0.5, tot = 0;
  for (let o = 0; o < oct; o++) { const k = 2 ** o; s += amp * vnoise(x * fx * k, y * fy * k, fx * k, fy * k, seed + o); tot += amp; amp *= 0.5; }
  return s / tot;
}

export interface TexSet { color: Uint8Array; rough: Uint8Array; bump: Uint8Array; w: number; h: number }
const mixc = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
const srgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

/** a smooth periodic field sampled on a res × res grid once and read back bilinearly (low-frequency noise is
 * ~20 × cheaper this way than evaluating fbm per texel) */
const fields = new Map<string, Float32Array>();
function field(key: string, res: number, fn: (x: number, y: number) => number): (x: number, y: number) => number {
  let g = fields.get(key);
  if (!g) { g = new Float32Array(res * res); for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) g[j * res + i] = fn(i / res, j / res); fields.set(key, g); if (fields.size > 64) fields.delete(fields.keys().next().value!); }
  const G = g;
  return (x, y) => {
    const fx = (((x % 1) + 1) % 1) * res, fy = (((y % 1) + 1) % 1) * res, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const i1 = (i + 1) % res, j1 = (j + 1) % res;
    return (G[j * res + i] * (1 - u) + G[j * res + i1] * u) * (1 - v) + (G[j1 * res + i] * (1 - u) + G[j1 * res + i1] * u) * v;
  };
}
/** Marble veins (tileable; x, y in 0–1 over a tile of `tile` metres): a few long, thin veins running mostly one way
 * (≈ 25° across the slab) — level lines of a gently meandering field — with Gaussian cross-sections (soft core, faint
 * mineral halo), widths that swell and thin along their length, stretches where a vein fades out, each vein bending
 * its own way, and occasional fine branches leaving them at a steeper angle. Widths are mm of surface, so the figure
 * is the same size on any part. Returns 0–1 vein strength. */
/** the cached noise fields the veins sample (build once per texture, not per pixel) */
export function veinFields() {
  return {
    F: field('vein-bend', 128, (a, b) => (fbm(a, b, 3, 1, 3, 61) - 0.5) * 0.3 + (fbm(a, b, 9, 2, 2, 62) - 0.5) * 0.05),
    S: field('vein-swell', 128, (a, b) => fbm(a, b, 3, 3, 2, 63)),
    D: field('vein-fade', 128, (a, b) => fbm(a, b, 2, 2, 2, 64)),
    B2: field('vein-bend2', 128, (a, b) => fbm(a, b, 3, 3, 3, 66) - 0.5),
    P: field('vein-patch', 128, (a, b) => fbm(a, b, 4, 4, 2, 67)),
  };
}
/** Fracture veins (Nero Marquina): veins are level lines of a domain-warped noise field stretched along one diagonal,
 * so their spacing, direction and curvature vary on their own; a fine jitter adds kinks, the width swells and thins
 * (S), brightness and fade vary per stretch (D), a second field at another angle gives crossing veins in patches, and
 * a faint, finer network fills between. Every field is periodic over the tile (integer shears only). */
export function fractureFields() {
  const warp = (a: number, b: number) => [a + 0.1 * (fbm(a, b, 3, 3, 3, 72) - 0.5), b + 0.1 * (fbm(a, b, 3, 3, 3, 73) - 0.5)];
  return {
    M: field('frac-main', 256, (a, b) => { const [p, q] = warp(a, b); return fbm(p, q + p, 1, 4, 4, 71) + 0.012 * (fbm(a, b, 24, 24, 2, 74) - 0.5); }),
    X: field('frac-cross', 256, (a, b) => { const [p, q] = warp(b, a); return fbm(p, q - 2 * p, 1, 3, 4, 75) + 0.01 * (fbm(a, b, 20, 20, 2, 76) - 0.5); }),
    N: field('frac-net', 256, (a, b) => fbm(a, b + a, 3, 10, 3, 77)), // fine, long, mostly along the main veins
  };
}
let fracF: ReturnType<typeof fractureFields> | null = null;
function fractureStrength(v: NonNullable<Appearance['vein']>, x: number, y: number, tile: [number, number], fl: ReturnType<typeof veinFields>): number {
  const F = (fracF ??= fractureFields()), span = Math.max(tile[0], tile[1]) * 1000, w = Math.max(0.4, v.widthMm) / span, e = 1 / 256;
  const lineAt = (f: (a: number, b: number) => number, levels: number[], width: number) => {
    const c = f(x, y), g = Math.hypot(f(x + e, y) - f(x - e, y), f(x, y + e) - f(x, y - e)) / (2 * e) || 1e-3;
    let best = 0;
    for (const L of levels) { const d = Math.abs(c - L) / g; best = Math.max(best, Math.exp(-((d / width) ** 2)) + 0.15 * Math.exp(-((d / (width * 6)) ** 2))); }
    return best;
  };
  const sw = 0.3 + 1.7 * fl.S(x, y) ** 1.5, bright = 0.45 + 0.55 * fl.D(x, y), fade = Math.min(1, Math.max(0, (fl.D(x, y) - 0.3) / 0.2));
  const n = Math.max(1, Math.round(v.count ?? 3));
  const levels = [0.5, 0.41, 0.6, 0.34, 0.66].slice(0, Math.min(2, n));
  const main = lineAt(F.M, levels, w * sw) * bright * fade;
  const patch = Math.min(1, Math.max(0, (fl.P(x, y) - 0.5) / 0.12));
  const cross = patch > 0 ? lineAt(F.X, [0.47, 0.55], w * 0.55 * sw) * patch * (v.branches ?? 0.5) : 0;
  const net = lineAt(F.N, [0.5], w * 0.35) * 0.16 * Math.min(1, Math.max(0, (fl.S(y, x) - 0.35) / 0.3));
  return Math.min(1, Math.max(main, cross, net) * v.amount);
}
/** Calacatta drifts: broad soft grey clouds along the main fracture veins (the same level lines, `drift.widthMm` wide,
 * a lumpy edge from a mid-scale noise), strongest where the vein is (D), patchy along its length (S) */
export function driftStrength(v: NonNullable<Appearance['vein']>, x: number, y: number, tile: [number, number], fl: ReturnType<typeof veinFields>): number {
  const dr = v.drift!, F = (fracF ??= fractureFields()), span = Math.max(tile[0], tile[1]) * 1000, e = 1 / 256;
  const c = F.M(x, y), g = Math.hypot(F.M(x + e, y) - F.M(x - e, y), F.M(x, y + e) - F.M(x, y - e)) / (2 * e) || 1e-3;
  const lump = 0.55 + 0.9 * fl.P(x * 2 % 1, y * 2 % 1), w = (dr.widthMm / span) * lump;
  let best = 0;
  for (const L of [0.5, 0.41]) { const d = Math.abs(c - L) / g; best = Math.max(best, Math.exp(-((d / w) ** 2))); }
  const along = Math.min(1, Math.max(0, (fl.S(x, y) - (dr.start ?? 0.45)) / 0.2));
  const t = Math.min(1, Math.max(0, (best - 0.3) / 0.4)), core = t * t * (3 - 2 * t);
  return Math.min(1, core * along * dr.amount);
}
/** Calacatta's second vein family (gold): fine lines of the crossing field and the fine network, in stretches */
export function accentStrength(v: NonNullable<Appearance['vein']>, x: number, y: number, tile: [number, number], fl: ReturnType<typeof veinFields>): number {
  const ac = v.accent!, F = (fracF ??= fractureFields()), span = Math.max(tile[0], tile[1]) * 1000, e = 1 / 256, w = Math.max(0.4, ac.widthMm) / span;
  const lineAt = (f: (a: number, b: number) => number, levels: number[], width: number) => {
    const c = f(x, y), g = Math.hypot(f(x + e, y) - f(x - e, y), f(x, y + e) - f(x, y - e)) / (2 * e) || 1e-3;
    let best = 0; for (const L of levels) { const d = Math.abs(c - L) / g; best = Math.max(best, Math.exp(-((d / width) ** 2))); } return best;
  };
  const show = Math.min(1, Math.max(0, (fl.D(y, x) - 0.35) / 0.2));
  return Math.min(1, Math.max(lineAt(F.X, [0.51], w * (0.6 + 0.8 * fl.S(y, x))), lineAt(F.N, [0.5], w * 0.8) * 0.7) * show * ac.amount);
}
export function veinStrength(v: NonNullable<Appearance['vein']>, x: number, y: number, tile: [number, number], fl = veinFields()): number {
  if (v.style === 'fracture') return fractureStrength(v, x, y, tile, fl);
  const span = Math.max(tile[0], tile[1]) * 1000, w = Math.max(0.4, v.widthMm) / span; // core half-width, tile units
  const n = Math.max(1, Math.round(v.count ?? 2)); // main veins per tile
  const { F, S, D, B2, P } = fl;
  if (v.style === 'cloud') {
    // light quartzite: wide soft Gaussian clouds (no core) along nearly straight level lines, their strength and width
    // drifting along their length; and fine straight lines of a denser family (2n + 1 per tile), each showing only in
    // stretches (P), so their spacing reads irregular. All periodic (integer shears, as below)
    const g = y + x / n + F(x, y) * v.warp, f = g * n, d = Math.abs(f - Math.round(f)) / n, sw = 0.35 + 1.6 * S(x, y) ** 1.5;
    const fade = Math.min(1, Math.max(0, (D(x, y) - 0.15) / 0.35)), wt = Math.max(2.5, 0.12 * v.widthMm) / span; // ≥ one texel of the 512 px tile
    const cloud = Math.exp(-((d / (w * sw)) ** 2)) * (0.3 + 0.7 * fade);
    const m = 2 * n + 1, f2 = (y + x / m + F(x, y) * v.warp * 1.3 + 0.04 * B2(x, y)) * m, d2 = Math.abs(f2 - Math.round(f2)) / m;
    const show = Math.min(1, Math.max(0, (P(x + 0.31, y) - 0.42) / 0.16)) * (v.branches ?? 0.5);
    const line = Math.exp(-((d2 / (wt * (0.6 + 0.8 * S(y, x)))) ** 2)) * 0.6 * show;
    return Math.min(1, Math.max(cloud * 0.55, line) * v.amount);
  }
  const vein = (sField: number, k: number, width: number) => {
    const f = sField * k, d = Math.abs(f - Math.round(f)) / k; // distance to the nearest level line (tile units, ≈)
    return Math.exp(-((d / width) ** 2)) + 0.2 * Math.exp(-((d / (width * 5)) ** 2)); // core + halo
  };
  // slope 1/n: veins cross the tile at ≈ 25° and each repeat shifts by one vein (still periodic)
  const main = vein(y + x / n + F(x, y) * v.warp, n, w * (0.4 + 1.2 * S(x, y))) * Math.min(1, Math.max(0, (D(x, y) - 0.28) / 0.22));
  const patch = Math.min(1, Math.max(0, (P(x, y) - 0.63) / 0.08));
  const branch = patch > 0 ? vein(y - 2 * x + B2(x, y) * 0.3 * v.warp + 0.37, n, w * 0.45) * patch : 0;
  return Math.min(1, (main + branch * (v.branches ?? 0.6)) * v.amount);
}

/** Procedural texture set for an appearance (colour in sRGB bytes, roughness and bump as grey bytes). */
export function textureSet(a: Appearance, w = TEX.w, h = TEX.h): TexSet {
  const color = new Uint8Array(w * h * 4), rough = new Uint8Array(w * h * 4), bump = new Uint8Array(w * h * 4);
  const tile = a.tileM ?? TILE_M[a.kind] ?? [0.2, 0.2];
  const base = srgb(a.color), alt = srgb(a.color2 ?? a.color);
  // per-texture constants and cached fields, hoisted out of the pixel loop
  const WL = a.wood ? srgb(a.wood.light) : base, WD = a.wood ? srgb(a.wood.dark) : base;
  const VF = a.vein ? veinFields() : null, VC = a.vein ? srgb(a.vein.color) : base;
  const DC = a.vein?.drift ? srgb(a.vein.drift.color) : base, AC = a.vein?.accent ? srgb(a.vein.accent.color) : base;
  const cloudF = a.vein ? field('stone-cloud', 128, (p, q) => fbm(p, q, 3, 3, 4, 3)) : null, hazeF = a.vein ? field('stone-haze', 128, (p, q) => fbm(p, q, 7, 7, 3, 4)) : null;
  const rowN = Math.round((tile[1] * 1000) / 0.6);
  const slubF = a.kind === 'fabric' ? field(`fabric-slub-${rowN}`, 512, (p, q) => fbm(p, q, 6, rowN / 4, 2, 42)) : null;
  const heatherF = a.kind === 'fabric' ? field('fabric-heather', 256, (p, q) => fbm(p, q, 12, 12, 3, 44)) : null; // ~1 cm mottling: too small to show the 12 cm repeat
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = i / w, y = j / h, k = (j * w + i) * 4;
    let c = base, r = a.roughness, b = 0.5;
    if (a.kind === 'wood' && a.wood) {
      const wd = a.wood, L = WL, D = WD;
      // a larger tile (materials.WIDE_TILE_M) keeps the fine detail (pores, late-wood breakup) at its size in mm: the
      // noise periods scale with the tile (Gauge r47 E: at the tile-relative periods they grew 3–5× into a blotchy
      // patchwork on the rb1 top)
      const ru = Math.max(1, Math.round(tile[0] / TILE_M.wood[0])), rv = Math.max(1, Math.round(tile[1] / TILE_M.wood[1]));
      const vmm = y * tile[1] * 1000, umm = x * tile[0] * 1000;
      const wob = (fbm(x, y, 3, 2, 3, 7) - 0.5) * (6 * wd.figure + 0.6);
      const cath = wd.quartersawn ? 0 : 6 * Math.sin((x * 2 * Math.PI)) * (fbm(x, y, 2, 1, 2, 9) + 0.3); // gentle arches on flat-sawn faces
      let ring = vmm + wob + cath; // ring coordinate (mm across the rings)
      if (wd.cathedral) {
        // plain-sawn: the board face cuts the log's tapering growth cones a little off the pith, so rings form nested
        // arches (cathedrals) along the board; one board per tile across (≈ glued-up boards on a wide top)
        const W = tile[1] * 1000, vc = 0.5 + (fbm(x, 0.5, 2, 1, 2, 17) - 0.5) * 0.16, d = 5;
        const arch = (0.5 + 0.5 * Math.sin(2 * Math.PI * x) * 0.8 + 0.1 * Math.sin(4 * Math.PI * x + 1.1)) ** 1.4 * 34 * wd.cathedral * Math.max(1, W / 80); // a wider board (materials.WIDE_TILE_M) draws a taller arch
        ring = Math.sqrt(d * d + ((y - vc) * W) ** 2) * 1.6 + arch + wob * 0.6;
      }
      const f = ((ring / wd.ringMm) % 1 + 1) % 1;
      let late = Math.max(0, Math.min(1, (f - 0.55) / 0.4)) ** 1.6;
      late *= 0.55 + 0.45 * fbm(x, y, ru, 8 * rv, 2, 11);
      const st = wd.streaks ?? 0;
      c = mixc(L, D, late * (1 - 0.5 * st));
      if (st > 0) {
        // walnut figure: long soft colour streaks with the grain, following the wavy grain (wob); the dark / light swing
        // is balanced so the face's mean stays at lookMeanLinear's mix (tintAppearance aims that mean at the slot hex)
        const sfx = Math.max(1, Math.round((tile[0] * 1000) / 120)), sfy = Math.max(1, Math.round((tile[1] * 1000) / 10));
        const sg = (fbm(x, y + (wob * 0.5) / (tile[1] * 1000), sfx, sfy, 3, 51) - 0.5) * 3.2 * st;
        c = sg > 0 ? mixc(c, D, Math.min(1, sg) * 0.55) : mixc(c, L, Math.min(1, -sg) * 0.55);
        c = mixc(c, D, 0.03 * st); // the softer ring lines skew most texels lighter: keep the face's median where it was
      }
      if (wd.bands) {
        // growth bands across the rings: darker (dense late wood) and lighter zones a few rings wide
        const bm = wd.bandMm ?? 12;
        const g = wd.cathedral // bands follow the arches
          ? (Math.sin((2 * Math.PI * ring) / bm) * 0.6 + Math.sin((2 * Math.PI * ring) / (bm * 2.7) + 1.3) * 0.4) * 1.1 * wd.bands
          : (fbm(x, y, 1, Math.max(1, Math.round((tile[1] * 1000) / bm)), 2, 41) - 0.5) * 2.4 * wd.bands; // straight stripes along the grain
        c = g > 0 ? mixc(c, D, Math.min(1, g) * 0.6) : mixc(c, L, Math.min(1, -g) * 0.45);
      }
      const pore = Math.max(0, Math.min(1, (fbm(x, y, 28 * ru, 96 * rv, 2, 13) - 0.58) / 0.14)) * wd.pores;
      c = mixc(c, D, pore * 0.45);
      r = a.roughness - 0.04 + late * 0.1;
      b = 0.5 - pore * 0.35 - late * 0.1;
      if ((wd.fleckAmount ?? 0) > 0 && wd.fleck) {
        // ray fleck: elongated flakes (≈ 26 × 5 mm) scattered over the quartersawn face
        const [flu, flv] = wd.fleckMm ?? [26, 5], fu = umm / flu, fv = vmm / flv, cu = Math.floor(fu), cv = Math.floor(fv);
        let fl = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const px = cu + dx, py = cv + dy, pw = Math.round(tile[0] * 1000 / flu), ph = Math.round(tile[1] * 1000 / flv);
          const hx = hash(((px % pw) + pw) % pw, ((py % ph) + ph) % ph, 21);
          if (hx > (wd.fleckAmount ?? 0) * 0.6) continue;
          const ox = px + hash(px, py, 22), oy = py + hash(px, py, 23);
          const d = Math.hypot(fu - ox, (fv - oy) * 1.0);
          fl = Math.max(fl, Math.max(0, Math.min(1, (0.32 - d) / 0.14)));
        }
        c = mixc(c, srgb(wd.fleck), fl * (wd.fleckMix ?? 0.85)); r -= fl * 0.12; b += fl * 0.15;
      }
      const big = 0.86 + 0.22 * fbm(x, y, 1, 1, 2, 17);
      c = c.map((v) => v * big);
    } else if (a.kind === 'stone') {
      if (a.vein) {
        // polished marble: soft cloudy lighter areas in the field (low frequency, never blotchy), then the veins
        const cloud = cloudF!(x, y), haze = hazeF!(x, y);
        c = mixc(base, alt, Math.min(1, Math.max(0, (cloud - 0.4) / 0.35)) * 0.8 + (haze - 0.5) * 0.15);
        const vs = veinStrength(a.vein, x, y, tile, VF!);
        if (a.vein.drift) c = mixc(c, DC, driftStrength(a.vein, x, y, tile, VF!));
        c = mixc(c, VC, vs);
        if (a.vein.accent) c = mixc(c, AC, accentStrength(a.vein, x, y, tile, VF!) * (1 - vs));
        r = a.roughness + (cloud - 0.5) * 0.03 + vs * 0.04; // veins a touch less polished
        b = 0.5 - vs * 0.04;
      } else {
        const m = 0.6 * fbm(x, y, 4, 4, 5, 3) + 0.5 * fbm(x, y, 2, 2, 3, 4);
        c = mixc(alt, base, Math.max(0, Math.min(1, (m - 0.35) / 0.4)));
        r = a.roughness - (fbm(x, y, 64, 64, 1, 5) > 0.72 ? 0.25 : 0);
        b = 0.5 + (m - 0.5) * 0.3;
      }
    } else if (a.kind === 'leather') {
      const n = fbm(x, y, 40, 40, 2, 31), big = fbm(x, y, 2, 2, 3, 32);
      c = mixc(mixc(base, alt, Math.max(0, (big - 0.35) / 0.35) * 0.55), alt, (1 - n) * 0.12);
      r = a.roughness + (0.5 - n) * 0.14; b = n;
    } else if (a.kind === 'fabric') {
      // fine plain weave in mm (0.6 mm thread pitch: well under a screen pixel at furniture distance, so it mip-maps to
      // a soft even colour and only shows close up), linen slubs (thicker weft runs a few cm long, a shade lighter or
      // darker), and broad heather. No structure larger than a thread repeats on a grid.
      const umm = x * tile[0] * 1000, vmm = y * tile[1] * 1000, P = 0.6;
      const tu = umm / P, tv = vmm / P, cu = Math.floor(tu), cv = Math.floor(tv), fu = tu - cu, fv = tv - cv;
      const over = ((cu + cv) & 1) === 0, wu = Math.sin(fu * Math.PI), wv = Math.sin(fv * Math.PI);
      const thread = over ? wv * (0.6 + 0.4 * wu) : wu * (0.6 + 0.4 * wv);
      // slubs: per weft thread (row cv), a random run along u that is thicker / off-shade
      const rr = ((cv % rowN) + rowN) % rowN;
      const slub = Math.max(0, slubF!(x, (rr + 0.5) / rowN) - 0.6) * 2.5 * (hash(rr, 0, 45) > 0.5 ? 1 : -0.6);
      const heather = heatherF!(x, y);
      const drift = hash(rr, 1, 46) - 0.5; // yarn-to-yarn shade
      // visible slub: the thread-level slubs mip away at room distance (a pixel is ≈ 1.5 mm there), so linen also gets
      // coarser weft runs — bands ≈ 2.4 mm tall (4 threads) whose shade wanders along u in runs of a few cm, offset per
      // band (a hash of the band, not a grid), plus a thin warp drift; together they read as a soft slubby weave
      const band = Math.floor(vmm / 2.4), bh = hash(band, 3, 47), run = slubF!((x + bh) % 1, ((band % rowN) + rowN + 0.5) % rowN / rowN);
      const coarse = (run - 0.5) * 1.6 * (bh > 0.35 ? 1 : 0.4) + (hash(Math.floor(umm / 3.1), 4, 48) - 0.5) * 0.25;
      const t = 0.5 + (heather - 0.5) * 0.45 + drift * 0.12 + slub * 0.35 + (thread - 0.6) * 0.4 + coarse * 0.3;
      c = mixc(alt, base, Math.min(1, Math.max(0, 0.35 + t * 0.6)));
      r = a.roughness - Math.abs(slub) * 0.05; b = Math.min(1, Math.max(0, 0.45 + thread * 0.35 + slub * 0.2 + coarse * 0.25));
    } else if (a.kind === 'metal') {
      if (a.anisotropy) { const s = fbm(x, y, 4, 128, 2, 51), hair = hash(Math.floor(y * h), 0, 55); r = a.roughness + (s - 0.5) * 0.06 + (hair - 0.5) * 0.04; b = s; } // hairlines: streaks along u, per-row jitter
      else { const m = fbm(x, y, 6, 6, 4, 52); r = a.roughness + (m - 0.5) * 0.06; /* ±0.03: the map must not push a polished metal rougher */ b = 0.5 + (fbm(x, y, 48, 48, 2, 53) - 0.5) * 0.4; if (a.color2) c = mixc(base, alt, Math.min(1, Math.max(0, (fbm(x, y, 16, 4, 3, 54) - 0.42) / 0.4)) * 0.3); /* patina: round ≈ 12 mm blotches on the 200 × 50 mm tile (5 × 5 drew 40 × 10 mm streaks that read as wood grain), at half the old contrast */ }
    }
    color[k] = toByte(c[0]); color[k + 1] = toByte(c[1]); color[k + 2] = toByte(c[2]); color[k + 3] = 255;
    const rr = toByte(Math.max(0.02, Math.min(1, r))); rough[k] = rough[k + 1] = rough[k + 2] = rr; rough[k + 3] = 255;
    const bb = toByte(Math.max(0, Math.min(1, b))); bump[k] = bump[k + 1] = bump[k + 2] = bb; bump[k + 3] = 255;
  }
  return { color, rough, bump, w, h };
}
