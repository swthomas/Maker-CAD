/**
 * Appearance (PBR) material library, shared by the real-time three.js view and the offline Blender / Cycles renderer.
 * One source of truth: the Blender script receives this table as JSON (see photorealJob), the 3D view builds
 * MeshPhysicalMaterials from the same numbers. Colours are sRGB hex; roughness / metallic are 0–1.
 *
 * Wood is procedural in both renderers and runs along each part's long axis: the glTF export and the 3D view
 * re-orient every part so its local X is the longest dimension, Y the width and Z the thickness (see grainFrame).
 */
export type AppearanceKind = 'wood' | 'leather' | 'fabric' | 'stone' | 'metal' | 'plastic';

export interface WoodSpec {
  /** early-wood (light) and late-wood (dark) colours */
  light: string; dark: string;
  /** ring spacing in mm (growth rings) */
  ringMm: number;
  /** quartersawn: rings run straight across the face, with medullary-ray fleck */
  quartersawn: boolean;
  /** ray fleck colour (lighter, glossier flakes) and density 0–1; 0 = none */
  fleck?: string; fleckAmount?: number;
  /** fleck flake size (mm along × across the grain; default 26 × 5) and how strongly it covers the wood (default 0.85) */
  fleckMm?: [number, number]; fleckMix?: number;
  /** growth bands: denser / lighter zones a few rings wide (wavelength bandMm, default 12) of contrast 0–1, so the
   * grain still reads at viewing distance where single rings (2–3 mm) blur together; 0 = none */
  bands?: number; bandMm?: number;
  /** plain-sawn cathedral figure 0–1: rings drawn as nested arches (a cone cut by the board face) instead of straight
   * lines, with the growth bands following the arches; 0 = straight grain */
  cathedral?: number;
  /** pore depth for the bump (0–1) and how wavy the grain lines are (0–1) */
  pores: number; figure: number;
}
export interface Appearance {
  id: string;
  label: string;
  kind: AppearanceKind;
  /** base colour (sRGB hex) */
  color: string;
  roughness: number;
  metallic: number;
  /** clear finish (oil / lacquer / waxed leather) 0–1 and its roughness */
  clearcoat?: number; clearcoatRoughness?: number;
  /** brushed metal: anisotropy 0–1 along the part's long axis */
  anisotropy?: number;
  /** cloth sheen 0–1 */
  sheen?: number;
  /** bump strength 0–1 and feature size in mm (leather grain, stone, powder-coat orange peel, fabric weave) */
  bump?: number; bumpMm?: number;
  /** secondary colour for stone veining / mottling / fabric weave */
  color2?: string;
  wood?: WoodSpec;
  /** marble veining: vein colour, typical width (mm), how many / how strong (0–1), and how much they wander (0–1) */
  /** style 'fracture' (Nero Marquina): level lines of a warped noise field — irregular spacing, width and brightness,
   * kinks, crossings and a faint secondary network (texGen.veinStrength); default: the older banded veins */
  vein?: { color: string; widthMm: number; amount: number; warp: number; count?: number; branches?: number; style?: 'fracture' };
  /** texture tile (metres along u × v) when it differs from the kind's default (big marble figure) */
  tileM?: [number, number];
}

export const APPEARANCES: Appearance[] = [
  // warmer, a little deeper than the old pale tan (#a07646 / light #b0844f): quartersawn white oak under an oil finish;
  // growth bands + larger, brighter ray fleck so the figure reads at table distance (Seth, Oct 18)
  { id: 'white-oak-qs', label: 'White oak, quartersawn (ray fleck)', kind: 'wood', color: '#86562a', roughness: 0.58, metallic: 0, clearcoat: 0.08, clearcoatRoughness: 0.55,
    wood: { light: '#9c6532', dark: '#45260e', ringMm: 2.6, quartersawn: true, fleck: '#d6a96c', fleckAmount: 0.55, fleckMm: [38, 7], fleckMix: 0.95, bands: 0.85, bandMm: 12, pores: 0.8, figure: 0.15 } },
  { id: 'walnut', label: 'Black walnut', kind: 'wood', color: '#3f2c23' /* cool dark chocolate: the old #5a3b26 read as copper next to copper legs */, roughness: 0.5, metallic: 0, clearcoat: 0.2, clearcoatRoughness: 0.45,
    wood: { light: '#4f3a2e', dark: '#261a15', ringMm: 3.5, quartersawn: false, pores: 0.45, figure: 0.45, bands: 0.5, bandMm: 14, cathedral: 0.6 } },
  { id: 'maple', label: 'Hard maple', kind: 'wood', color: '#bc9460', roughness: 0.42, metallic: 0, clearcoat: 0.4, clearcoatRoughness: 0.25, // oiled honey-cream (was #dcc49a: read near-white in the lite view, Oct 18)
    wood: { light: '#c8a26e', dark: '#9c723e', ringMm: 3.0, quartersawn: false, pores: 0.12, figure: 0.3, bands: 0.6, bandMm: 12, cathedral: 0.5 } },
  { id: 'cherry', label: 'Cherry', kind: 'wood', color: '#9a5634', roughness: 0.42, metallic: 0, clearcoat: 0.45, clearcoatRoughness: 0.25,
    wood: { light: '#a8603a', dark: '#6e351c', ringMm: 2.8, quartersawn: false, pores: 0.2, figure: 0.35, bands: 0.55, bandMm: 12, cathedral: 0.6 } },
  // plain-sawn white oak, clear finish: light-to-medium golden / greyish tan with brown grain lines and cathedral arches
  // (Oct 18 4:42: #8e5c2e read saturated orange / teak with heavy dark streaks in the browser)
  { id: 'white-oak-flat', label: 'White oak, plain-sawn (cathedral grain)', kind: 'wood', color: '#8a6846', roughness: 0.5, metallic: 0, clearcoat: 0.12, clearcoatRoughness: 0.45,
    wood: { light: '#a3876a', dark: '#614c3a', ringMm: 4.5, /* a touch less honey (Oct 18: was #9c7a52 / #5e442c) */ quartersawn: false, pores: 0.55, figure: 0.4, bands: 0.55, bandMm: 14, cathedral: 1 } },
  { id: 'leather-saddle-tan', label: 'Leather, saddle tan', kind: 'leather', color: '#a3663a', roughness: 0.45, metallic: 0, clearcoat: 0.3, clearcoatRoughness: 0.3, sheen: 0.15, bump: 0.35, bumpMm: 1.3, color2: '#7a4724' },
  { id: 'leather-cognac', label: 'Leather, cognac', kind: 'leather', color: '#7a3a1a', roughness: 0.42, metallic: 0, clearcoat: 0.35, clearcoatRoughness: 0.28, sheen: 0.15, bump: 0.32, bumpMm: 1.2, color2: '#552710' },
  { id: 'leather-brown', label: 'Leather, saddle brown', kind: 'leather', color: '#5b3420', roughness: 0.68, metallic: 0, clearcoat: 0.05, clearcoatRoughness: 0.6, bump: 0.35, bumpMm: 1.2, color2: '#3e2214' },
  { id: 'leather-black', label: 'Leather, black', kind: 'leather', color: '#1c1714', roughness: 0.5, metallic: 0, clearcoat: 0.2, clearcoatRoughness: 0.45, bump: 0.3, bumpMm: 1.1, color2: '#0e0b09' },
  { id: 'fabric-linen', label: 'Fabric, oatmeal linen', kind: 'fabric', color: '#bdb09a', roughness: 0.9, metallic: 0, sheen: 0.5, bump: 0.25, bumpMm: 0.9, color2: '#8f826c' },
  { id: 'fabric-charcoal', label: 'Fabric / brush pile, charcoal', kind: 'fabric', color: '#1d1d1f', roughness: 0.95, metallic: 0, sheen: 0.5, bump: 0.3, bumpMm: 0.6, color2: '#121214' },
  { id: 'slate', label: 'Honed slate (gray-green / black)', kind: 'stone', color: '#2b322f', roughness: 0.62, metallic: 0, bump: 0.12, bumpMm: 6, color2: '#1a1f1d' },
  { id: 'stone-limestone', label: 'Limestone', kind: 'stone', color: '#cfc5b0', roughness: 0.75, metallic: 0, bump: 0.2, bumpMm: 4, color2: '#b3a88f' },
  { id: 'marble-calacatta', label: 'Marble, Calacatta (bold gold-grey veins)', kind: 'stone', color: '#f2ede4', roughness: 0.14, metallic: 0, clearcoat: 0.4, clearcoatRoughness: 0.08, bump: 0.02, bumpMm: 8, color2: '#e4ddd0',
    vein: { color: '#8f7d63', widthMm: 7, amount: 0.85, warp: 0.9, count: 2, branches: 0.7 }, tileM: [1.4, 1.4] }, // few long bold veins, polished (Oct 18 4:42) // veins a little softer / lighter (was #7d6c55 × 0.9: read busy, Oct 18)
  { id: 'marble-carrara', label: 'Marble, Carrara (fine grey veins)', kind: 'stone', color: '#ebe9e5', roughness: 0.16, metallic: 0, clearcoat: 0.35, clearcoatRoughness: 0.1, bump: 0.02, bumpMm: 8, color2: '#d9d8d6',
    vein: { color: '#8a8e94', widthMm: 2.5, amount: 0.6, warp: 1, count: 4, branches: 0.8 }, tileM: [1.0, 1.0] },
  { id: 'marble-nero', label: 'Marble, Nero Marquina (white veins on black)', kind: 'stone', color: '#0b0b0d', roughness: 0.1, metallic: 0, clearcoat: 0.5, clearcoatRoughness: 0.06, bump: 0.02, bumpMm: 8, color2: '#1b1b1f',
    // deep black polished field, a few long thin white veins mostly one way with fine branches, soft cloudy areas; the
    // tile (1.6 m) is most of a dining top, vein widths in mm (Oct 18 4:42: was a grey crackle network)
    vein: { color: '#e8e5de', widthMm: 1.3, amount: 0.95, warp: 0.8, count: 3, branches: 0.5, style: 'fracture' }, tileM: [1.6, 1.6] },
  { id: 'steel-blackened', label: 'Steel, blackened (oiled)', kind: 'metal', color: '#2a2a2b', roughness: 0.42, metallic: 0.85, clearcoat: 0.2, clearcoatRoughness: 0.4, bump: 0.08, bumpMm: 3, color2: '#3c3b38' },
  { id: 'steel-brushed', label: 'Steel, brushed', kind: 'metal', color: '#b4b6b8', roughness: 0.3, metallic: 1, anisotropy: 0.75 },
  { id: 'steel-powder', label: 'Steel, satin black powder coat', kind: 'metal', color: '#151617', roughness: 0.48, metallic: 0, clearcoat: 0.3, clearcoatRoughness: 0.45, bump: 0.08, bumpMm: 0.7 },
  { id: 'brass', label: 'Brass', kind: 'metal', color: '#d6b46a', roughness: 0.25, metallic: 1, anisotropy: 0.3 },
  // brushed-hairline copper (the briefs' 'Metal texture: brushed hairline'): deep saturated copper, linear (0.69, 0.28, 0.10) —
  // the old #f7a681 (0.93, 0.38, 0.22) read as flat salmon-pink plastic in the browser (Oct 18 4:42); hairline anisotropy
  // across the long axis keeps the studio's light-to-dark run along a leg and smears it sideways
  { id: 'copper', label: 'Copper (brushed)', kind: 'metal', color: '#d9905a', roughness: 0.2, metallic: 1, anisotropy: 0.15 },
  { id: 'bronze', label: 'Bronze (hand-rubbed)', kind: 'metal', color: '#8c6a45', roughness: 0.32, metallic: 1, color2: '#6e5134' },
  { id: 'copper-aged', label: 'Copper, aged (brown patina)', kind: 'metal', color: '#8e5f3a', roughness: 0.32 /* waxed patina: 0.42 spread the highlight too thin for a 32 mm leg at room distance */, metallic: 1, color2: '#5e3b22' },
  { id: 'copper-verdigris', label: 'Copper, verdigris', kind: 'metal', color: '#4f8a72', roughness: 0.62, metallic: 0.35, color2: '#2f5f52', bump: 0.15, bumpMm: 2 },
  { id: 'plywood', label: 'Plywood (backer)', kind: 'wood', color: '#6b4c32', roughness: 0.7, metallic: 0,
    wood: { light: '#7a5a3c', dark: '#5a3e28', ringMm: 4, quartersawn: false, pores: 0.2, figure: 0.6 } },
  { id: 'clay', label: 'Matte clay (studio)', kind: 'plastic', color: '#c9c4bc', roughness: 0.7, metallic: 0 },
];

export const APPEARANCE_IDS = APPEARANCES.map((a) => a.id);
export const DEFAULT_APPEARANCE = 'clay';
const variantCache = new Map<string, Appearance>();
/** Look by id, with variant suffixes:
 *   `~straight`      the same wood with straight grain (no cathedral arches): narrow parts (legs, rails) are cut from
 *                    the edge of a board, where plain-sawn wood shows straight lines;
 *   `~tint=#rrggbb`  the look re-coloured to a source's own slot colour (its JSON hex): the base colour becomes the
 *                    tint and every other colour of the look (wood early / late wood, mottling, metal patina) is scaled
 *                    by the same per-channel (linear) ratio, so the figure keeps its contrast around the new colour;
 *   `~honed`         stone with a honed (matte) finish: no clearcoat, roughness ≥ 0.55 (the source's finish: honed). */
export const appearanceById = (id: string | undefined): Appearance => {
  if (id?.includes('~')) {
    const hit = variantCache.get(id); if (hit) return hit;
    const [baseId, ...flags] = id.split('~');
    let a = appearanceById(baseId);
    const tint = flags.find((f) => /^tint=#[0-9a-f]{6}$/i.test(f))?.slice(5);
    if (tint) a = tintAppearance(a, tint);
    if (flags.includes('honed') && a.kind === 'stone') a = { ...a, label: `${a.label} — honed`, roughness: Math.max(0.55, a.roughness), clearcoat: 0, clearcoatRoughness: undefined };
    if (flags.includes('straight') && a.wood?.cathedral) a = { ...a, label: `${a.label} — straight grain`, wood: { ...a.wood, cathedral: 0 } };
    a = { ...a, id };
    variantCache.set(id, a); return a;
  }
  return APPEARANCES.find((a) => a.id === id) ?? APPEARANCES.find((a) => a.id === DEFAULT_APPEARANCE)!;
};
const linToHex = (c: number[]) => `#${c.map((v) => { const x = Math.max(0, Math.min(1, v)); const s = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055; return Math.round(s * 255).toString(16).padStart(2, '0'); }).join('')}`;
/** the look's average albedo (linear): what a tint must land on */
export function lookMeanLinear(a: Appearance): [number, number, number] {
  if (a.wood) { const L = srgbToLinear(a.wood.light), D = srgbToLinear(a.wood.dark); return [0, 1, 2].map((i) => 0.68 * L[i] + 0.32 * D[i]) as [number, number, number]; }
  // share of the secondary colour in the texture's average (texGen): leather patches ≈ 15 %, fabric weave ≈ 35 %, stone mottling ≈ 15 %
  if (a.color2 && a.kind !== 'metal') { const B = srgbToLinear(a.color), C = srgbToLinear(a.color2), w = a.kind === 'fabric' ? 0.35 : 0.15; return [0, 1, 2].map((i) => (1 - w) * B[i] + w * C[i]) as [number, number, number]; }
  return srgbToLinear(a.color);
}
export function tintAppearance(a: Appearance, hex: string): Appearance {
  // non-metals: aim a little under the hex's saturation — the default view's Neutral tone mapping lifts the chroma of
  // mid tones (it subtracts a small constant from every channel), which read as honey oak / orange cherry
  const T0 = srgbToLinear(hex), Y = 0.2126 * T0[0] + 0.7152 * T0[1] + 0.0722 * T0[2];
  const T = a.kind === 'metal' ? T0 : T0.map((v) => Y + (v - Y) * TINT_CHROMA);
  const M = lookMeanLinear(a), k = [0, 1, 2].map((i) => T[i] / Math.max(1e-4, M[i]));
  const sc = (h: string | undefined) => (h ? linToHex(srgbToLinear(h).map((v, i) => v * k[i])) : h);
  return {
    ...a, label: `${a.label} (${hex})`,
    color: a.kind === 'metal' ? hex : sc(a.color)!,
    ...(a.color2 ? { color2: sc(a.color2) } : {}),
    ...(a.wood ? { wood: { ...a.wood, light: sc(a.wood.light)!, dark: sc(a.wood.dark)!, ...(a.wood.fleck ? { fleck: sc(a.wood.fleck) } : {}) } } : {}),
  };
}
/** share of a slot hex's chroma a non-metal tint keeps (see tintAppearance) */
export const TINT_CHROMA = 0.88;
export const TINT = (hex: string) => `~tint=${hex.toLowerCase()}`;
export const STRAIGHT = '~straight';
export const HONED = '~honed';
/** a stone slot's finish word that means a matte (non-polished) surface */
export const isHonedFinish = (f: string | undefined) => !!f && /hon(e|ed)|matte|leather(ed)?|brushed|flamed|satin/i.test(f) && !/polish/i.test(f);
/** the look a part of these dimensions (mm) shows: cathedral woods on narrow parts (both smaller sides under
 * 120 mm, e.g. a 64 mm leg or a 32 mm rail) use their straight-grain variant */
export function lookForPart(look: string, dims: { width: number; height: number; depth: number } | undefined): string {
  if (!dims) return look;
  const a = APPEARANCES.find((x) => x.id === look.split('~')[0]);
  if (!a?.wood?.cathedral || look.includes(STRAIGHT)) return look;
  const [s0, s1] = [dims.width, dims.height, dims.depth].sort((p, q) => p - q);
  return s0 < 120 && s1 < 120 ? look + STRAIGHT : look;
}

/** sRGB hex → linear RGB 0–1 (what Cycles and three's physical materials expect). */
export function srgbToLinear(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return [ch((n >> 16) & 255), ch((n >> 8) & 255), ch(n & 255)];
}

/** Minimal part description the mapping needs (recliner PosedPart / DecoPart, or anything with these fields). */
export interface LookPart { id: string; material?: string; shade?: string; deco?: { look?: string } }
/** Default appearance for a recliner part: quartersawn white oak frame, walnut accents, leather cushions,
 * blackened / powder-coated steel, slate panels, copper lever knob. */
export function appearanceForPart(p: LookPart): string {
  const look = p.deco?.look;
  if (look === 'slate') return 'slate';
  if (look === 'copper') return 'copper';
  if (look === 'brush') return 'fabric-charcoal';
  if (look === 'ply') return 'plywood';
  if (p.material === 'steel') return p.shade === 'dark' ? 'steel-powder' : 'steel-blackened';
  if (p.material === 'pad') return 'leather-brown';
  if (p.material === 'leather') return 'leather-black';
  if (p.material === 'oak') return p.shade === 'dark' ? 'walnut' : 'white-oak-qs';
  return DEFAULT_APPEARANCE;
}
/** Default appearance for a density-library material (mass properties) so timeline bodies look like what they are. */
export function appearanceForDensity(id: string | undefined): string {
  const map: Record<string, string> = { 'red-oak': 'white-oak-qs', 'white-oak': 'white-oak-qs', 'european-oak': 'white-oak-qs', 'hard-maple': 'maple', 'soft-maple': 'maple', 'black-walnut': 'walnut',
    'mild-steel': 'steel-blackened', 'stainless-304': 'steel-brushed', 'aluminium-6061': 'steel-brushed', slate: 'slate' };
  return (id && map[id]) || DEFAULT_APPEARANCE;
}

/** Validate an appearance map from a project file. */
export function checkAppearanceMap(o: unknown): Record<string, string> {
  if (o === undefined || o === null) return {};
  if (typeof o !== 'object' || Array.isArray(o)) throw new Error('appearance must map body ids to appearance ids');
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    if (typeof v !== 'string') throw new Error('appearance must map body ids to appearance ids');
    if (!APPEARANCE_IDS.includes(v)) throw new Error(`unknown appearance “${v}” for ${k}`);
    out[k] = v;
  }
  return out;
}
