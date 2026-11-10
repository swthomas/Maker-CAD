/**
 * Default-view ("lite") lighting constants for imported-part looks, kept free of DOM / WebGL so node checks
 * (scripts/copper-sanity.mts, tests) use the very numbers the 3D view uses.
 */
/** Default-view tone mapping exposure (three NeutralToneMapping; was ACES × 1, which washed the slot colours out):
 * at 0.88 the lit faces land within ΔE00 ≈ 2–7 of the JSON hex in the real-GPU probes (scripts/snap-colors.mts). */
export const LITE_EXPOSURE = 0.88;
/** three r186 NeutralToneMapping (Khronos PBR Neutral) of a linear colour, with the default-view exposure (node checks) */
export function neutralTone(c: [number, number, number], exposure = LITE_EXPOSURE): [number, number, number] {
  let v = c.map((x) => x * exposure) as [number, number, number];
  const x = Math.min(...v), off = x < 0.08 ? x - 6.25 * x * x : 0.04; v = v.map((y) => y - off) as typeof v;
  const S = 0.76, D = 0.15, peak = Math.max(...v); if (peak < S) return v;
  const d = 1 - S, np = 1 - (d * d) / (peak + d - S); v = v.map((y) => (y * np) / peak) as typeof v;
  const g = 1 - 1 / (D * (peak - np) + 1); return v.map((y) => y + (np - y) * g) as typeof v;
}
/** Image-based light strength in the default modes (lower than realistic: no AO / shadows to ground it). */
export const LITE_ENV_INTENSITY = 0.55;
/** envMap intensity of metal looks in the default view (the room environment otherwise sits at LITE_ENV_INTENSITY) */
export const METAL_LITE_ENV = 1.0;
/**
 * Warm metals (copper, aged copper, bronze, brass, and their slot tints) in the default view: a dark slot hex used as
 * F0 (brown-patina copper #7d4a2a is linear Y ≈ 0.09) reflects too little of the studio, so legs, bands and inlays
 * read as wood or bronze — no highlight, darker than a walnut top (Gauge r7: legs #381901 at 3/4). Their studio
 * reflection is lifted (as an F0 lift: metalF0Lift) until the look's mean F0 luminance reads as METAL_F0_FLOOR, capped
 * at METAL_ENV_BOOST_MAX;
 * bright copper / brass (Y ≥ the floor) are unchanged; dark cool metals: see METAL_DARK_LIFT.
 */
export const METAL_F0_FLOOR = 0.3;
export const METAL_ENV_BOOST_MAX = 3;
const WARM_METALS = new Set(['copper', 'copper-aged', 'bronze', 'brass']);
const lin1 = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lumHex = (h: string) => { const v = [1, 3, 5].map((i) => lin1(parseInt(h.slice(i, i + 2), 16) / 255)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
/** the default-view reflection multiplier of a metal look (applied by metalF0Lift) */
export function metalEnvBoost(look: { id: string; color: string; color2?: string; metallic: number }): number {
  if (look.metallic < 0.5 || !WARM_METALS.has(look.id.split('~')[0])) return 1;
  const y = look.color2 ? 0.85 * lumHex(look.color) + 0.15 * lumHex(look.color2) : lumHex(look.color);
  return Math.min(METAL_ENV_BOOST_MAX, Math.max(1, METAL_F0_FLOOR / Math.max(1e-3, y)));
}
/**
 * How the default view lifts warm metals (Gauge r9). Every warm finish aims at the SAME thing: its front-lit face drawing
 * its own slot hex × METAL_HEX_GAIN (display-linear), so finishes keep their relative brightness and saturation (the
 * old lift pulled every finish to one F0 luminance: brown patina #7d4a2a and bright #c97a40 drew ΔE00 2 apart, against
 * 22.5 between their hexes). Per channel, F0 = the Neutral tone map's toe undone (it subtracts nearly the darkest
 * channel, which crushed blue and drew copper yellower and more saturated than its hex: 31–33° for the 29° pulls) ÷ the
 * studio's nominal front-lit reflection METAL_STUDIO_E. The F0 is capped at 0.95 per channel (scaled as a whole, hue
 * kept) and is never below the hex itself; only part of the toe is undone (METAL_TOE_SHARE: all of it drew bright faces
 * salmon). Applied as a colour on the material (× the slot-hex map), not as envMap
 * intensity: that also scales the white Fresnel term (peach lit faces: Gauge r8). Cool metals: METAL_DARK_LIFT.
 */
export const METAL_HEX_GAIN = 1.85;
/** how far the gain leans towards dark finishes, (Y / METAL_GAIN_REF_Y)^−METAL_GAIN_LEAN: 0 is one common factor (r9,
 * as Gauge asked: a lean of 0.4 brought patina vs bright copper back down to ΔE00 4–8 on the shaded faces), 1 every
 * finish to the same brightness (the pre-r9 lift) */
export const METAL_GAIN_LEAN = 0;
export const METAL_GAIN_REF_Y = 0.2;
export function metalHexGain(look: { color: string; color2?: string }): number {
  const y = look.color2 ? 0.85 * lumHex(look.color) + 0.15 * lumHex(look.color2) : lumHex(look.color);
  return METAL_HEX_GAIN * (Math.max(1e-3, y) / METAL_GAIN_REF_Y) ** -METAL_GAIN_LEAN;
}
export const METAL_STUDIO_E = 0.9;
export const METAL_F0_MAX = 0.95;
/**
 * Warm metals see the studio this much brighter (envMap intensity), with the grazing white Fresnel term held where it
 * was (specularF90 = 1 / this): the headroom lets bright copper reach its hex × METAL_HEX_GAIN with F0 ≤ 0.95, so a
 * dark finish is not lifted past a bright one's ceiling (that compressed patina vs bright to ΔE00 2), and dark copper's
 * side faces don't wash to salmon (the white term grew with the envMap intensity: Gauge r8).
 */
export const METAL_WARM_ENV = 1.6;
export function metalWarmEnv(look: { id: string; metallic: number }): number {
  return look.metallic >= 0.5 && WARM_METALS.has(look.id.split('~')[0]) ? METAL_WARM_ENV : 1;
}
/** the inverse of neutralTone's toe for a display-linear colour (before exposure) */
export function neutralToeInverse(t: [number, number, number], exposure = LITE_EXPOSURE, share = 1): [number, number, number] {
  const mn = Math.min(...t), m = mn < 0.04 ? 0.4 * Math.sqrt(Math.max(0, mn)) : mn + 0.04;
  return t.map((v) => (v + share * (m - mn)) / exposure) as [number, number, number];
}
/** how much of the toe a warm metal's F0 undoes: the toe is an offset at one brightness, F0 a factor at every
 * brightness, so undoing all of it greys the faces that mirror the bright panels (salmon side bands) */
export const METAL_TOE_SHARE = 0.3;
const hexLin = (h: string): [number, number, number] => [1, 3, 5].map((i) => lin1(parseInt(h.slice(i, i + 2), 16) / 255)) as [number, number, number];
/** per-channel multiplier of a metal look's base colour in the default view (1, 1, 1: unchanged) */
/**
 * Dark cool metals (blackened steel: hex luminance under METAL_DARK_Y) reflect their hex × METAL_DARK_LIFT. A near-black
 * F0 straight from the hex drew the default view's faces 5–6.7 ΔE00 below #2b2d30. Those faces mirror the studio's dim
 * walls, and the tone map's toe crushes them (Gauge r11; r9's copper~tint path had lifted it by accident). A neutral
 * grey has no hue to keep, so this is one factor. Bright steel and warm metals are unaffected.
 */
export const METAL_DARK_Y = 0.1;
export const METAL_DARK_LIFT = 1.8;
/**
 * Warm metals' F0 is pulled this far towards its own luminance (hue and brightness held). The default view still drew
 * every copper finish more orange and saturated than its slot hex, the studio's coloured reflections compounding the
 * crushed blue the toe inverse only partly restores (Gauge r45 #12: copper_brown #6c402b drew #733b17, ΔE00 5.3;
 * #7d4a2a drew #935223). Dark finishes only (metalWarmDesat). Corrects the render to the JSON colour only: no patina, no new hex.
 */
export const METAL_WARM_DESAT = 0.3;
/** full for dark (patina) finishes, hex luminance ≤ Y0; none from Y1 up: bright copper #c97a40 / #b87333 drew within
 * 3–4.5 ΔE00 and desaturating it greyed it (4.7–5.5) */
export const METAL_DESAT_Y0 = 0.1;
export const METAL_DESAT_Y1 = 0.18;
export function metalWarmDesat(hex: string): number {
  return METAL_WARM_DESAT * Math.max(0, Math.min(1, (METAL_DESAT_Y1 - lumHex(hex)) / (METAL_DESAT_Y1 - METAL_DESAT_Y0)));
}
export function metalF0Lift(look: { id: string; color: string; color2?: string; metallic: number }): [number, number, number] {
  if (look.metallic >= 0.5 && !WARM_METALS.has(look.id.split('~')[0]) && lumHex(look.color) < METAL_DARK_Y) return [METAL_DARK_LIFT, METAL_DARK_LIFT, METAL_DARK_LIFT];
  if (look.metallic < 0.5 || !WARM_METALS.has(look.id.split('~')[0])) return [1, 1, 1];
  const H = hexLin(look.color), g = metalHexGain(look), F = neutralToeInverse(H.map((v) => v * g) as [number, number, number], LITE_EXPOSURE, METAL_TOE_SHARE).map((v) => v / (METAL_STUDIO_E * METAL_WARM_ENV));
  const y = 0.2126 * F[0] + 0.7152 * F[1] + 0.0722 * F[2], d = 1 - metalWarmDesat(look.color), G = F.map((v) => y + (v - y) * d);
  const top = Math.max(...G), k = top > METAL_F0_MAX ? METAL_F0_MAX / top : 1;
  return G.map((v, i) => Math.max(1, (v * k) / Math.max(1e-4, H[i]))) as [number, number, number];
}
/**
 * Dark woods in the default view: the tone map's toe subtracts the darkest channel (blue) almost whole from a dark
 * colour, so a walnut slot drew 4–7 ΔE00 darker and redder than its hex (#784c2e lit faces #734219, shaded #653912;
 * Gauge r36 #13, r44). Their albedo is lifted per channel by WOOD_TOE_SHARE of the toe's inverse at a typical lit face
 * (WOOD_TOE_E), weighted by darkness: full under WOOD_TOE_Y0 luminance, none above WOOD_TOE_Y1, so oak, maple and the
 * light woods are unchanged (near-black ones mostly: WOOD_TOE_YK). Default view only (like metalF0Lift); the realistic view and the Blender looks keep the
 * tinted albedo.
 */
export const WOOD_TOE_SHARE = 0.6;
export const WOOD_TOE_E = 1.15;
export const WOOD_TOE_Y0 = 0.1;
export const WOOD_TOE_Y1 = 0.2;
/** near-black (ebonised) woods fade back out below this luminance: their channels are all in the toe, so undoing it
 * greyed #1f1b19 to #2f2a26 (lit faces were already within 3 ΔE00) */
export const WOOD_TOE_YK = 0.03;
export function woodToeLift(mean: [number, number, number]): [number, number, number] {
  const Y = 0.2126 * mean[0] + 0.7152 * mean[1] + 0.0722 * mean[2];
  const w = Math.max(0, Math.min(1, (WOOD_TOE_Y1 - Y) / (WOOD_TOE_Y1 - WOOD_TOE_Y0), Y / WOOD_TOE_YK));
  if (w <= 0) return [1, 1, 1];
  const e = WOOD_TOE_E * LITE_EXPOSURE, F = neutralToeInverse(mean.map((v) => v * e) as [number, number, number], 1, WOOD_TOE_SHARE * w);
  return F.map((v, i) => Math.max(1, v / e / Math.max(1e-4, mean[i]))) as [number, number, number];
}
/**
 * Light veined stones (marble, quartzite) in the default view: their tops face the dim room ceiling, at STONE_LITE_ENV,
 * and drew ≈ 6 L* under the slot hex (light quartzite #cacbc6 at L 75.5 vs the photo's 81.6: Gauge r36 #13, r44). Their
 * albedo is scaled by STONE_LITE_GAIN, fully above STONE_GAIN_Y1 luminance, none under STONE_GAIN_Y0 (Nero, slate keep
 * theirs), the top channel held at STONE_ALBEDO_MAX. Default view only.
 */
export const STONE_LITE_GAIN = 1.18;
export const STONE_GAIN_Y0 = 0.3;
export const STONE_GAIN_Y1 = 0.45;
export const STONE_ALBEDO_MAX = 0.92;
export function stoneLiteGain(mean: [number, number, number]): number {
  const Y = 0.2126 * mean[0] + 0.7152 * mean[1] + 0.0722 * mean[2];
  const w = Math.max(0, Math.min(1, (Y - STONE_GAIN_Y0) / (STONE_GAIN_Y1 - STONE_GAIN_Y0)));
  const g = 1 + (STONE_LITE_GAIN - 1) * w, top = Math.max(...mean);
  return Math.max(1, Math.min(g, STONE_ALBEDO_MAX / Math.max(1e-4, top)));
}
/** wood looks in the default view see the room environment at this fraction of LITE_ENV_INTENSITY (their own envMap):
 * the bright room washed oiled woods towards straw; less ambient keeps them warm and deep without darkening the
 * albedo (the Blender / realistic looks are unchanged) */
export const WOOD_LITE_ENV = 0.7;
/** polished veined stone (marble) in the default view: the room environment at this fraction (the bright room laid a
 * grey sheen over Nero Marquina; the key / rim highlights and clearcoat still read as polish) */
export const STONE_LITE_ENV = 0.45;
/**
 * Camera-relative specular lights. Offsets are in camera space (x right, y up, z towards the viewer) × the orbit
 * distance. The key sits close to the view axis (≈ 25° off), so faces turned to the camera fall inside a roughness-0.3
 * highlight lobe; with a far-off key a flat face never shows one. The rim comes from behind for edge highlights.
 */
export const LITE_LIGHTS = {
  key: { color: 0xfffaf3, intensity: 2.0, offset: [-0.3, 0.38, 1] as [number, number, number] },
  rim: { color: 0xe8f0ff, intensity: 1.2, offset: [0.9, 0.6, -1.4] as [number, number, number] },
};
/** Rounded-edge radius (mm) of a box part in the looks view: 10 % of its thinnest side, at most 4 mm (none under 3 mm;
 * upholstery: see below),
 * wide enough to read as a lit edge at room distance. Edge lines stay those of the sharp box. */
export function bevelRadius(d: { width: number; height: number; depth: number }, kind?: string): number {
  const t = Math.min(d.width, d.height, d.depth);
  // upholstery (fabric / leather cushions, arms, backs): a sewn, stuffed edge — 20 mm, at most a quarter of the thinnest side
  if (kind === 'fabric' || kind === 'leather') return t < 3 ? 0 : Math.min(UPHOLSTERY_BEVEL_MM, t * 0.25);
  return t < 3 ? 0 : Math.min(4, t * 0.1);
}
/** rounded edge of upholstered parts in the looks view (mm; the brief: 15–25 mm) */
export const UPHOLSTERY_BEVEL_MM = 20;
/** A CPU WebGL implementation (SwiftShader, llvmpipe, softpipe, Microsoft Basic Render): no GPU, every pixel costs CPU. */
export const isSoftwareRenderer = (unmasked: string) => /swiftshader|llvmpipe|softpipe|software|basic render/i.test(unmasked);

/**
 * Studio environment for METAL looks in the default view (wood, stone, cloth keep the dimmed room environment).
 * A vertical box face seen from above reflects the floor; in an evenly lit room that is a dull, uniform grey, which is
 * why copper read as matte paint; a studio with dark regions turns faces mirroring them walnut-brown (Gauge r8).
 * Radiance in linear units for a world direction (y up); the 3D view bakes it into an equirect DataTexture → PMREM,
 * scripts/copper-sanity.mts samples it directly.
 */
/**
 * The metals' studio: a broad, bright surround with directional structure. Every direction a metal face can mirror
 * sees some bright, near-neutral light (no near-black regions: Gauge r8, faces mirroring the old dark side went
 * walnut-brown — the front band #542903, the shaded back leg), yet the surround is far from uniform, so each part
 * grades: a vertical gradient (a broad peak where side faces mirror), a broad key lobe on the viewer's right, four
 * large softbox panels 90° apart round the horizon (tall: they reach up the walls), a narrow strip behind the camera,
 * bright walls above the horizon and an overhead softbox. Two side faces of a box mirror directions 180° apart, so they
 * read at different values — both copper; rounded edges sweep through the panels and light up.
 * The studio is a finite sphere round the model (metalStudioSphere; the view projects reflections onto it), so
 * different points of one flat face see different parts of it — a long band or a leg face grades along its length
 * even in an orthographic view, where every pixel of a flat face mirrors the same direction.
 * Azimuths are relative to the camera (φ = 0: towards the camera, −90°: the viewer's right): the view rotates the
 * environment with the camera's yaw (metalEnvYaw), like the camera-relative key / rim lights. The texture itself is
 * laid out for the default view direction (METAL_STUDIO.viewDir), so at the default view the rotation is 0.
 */
export const METAL_STUDIO = {
  viewDir: [1280, 430, 1560] as [number, number, number], // the default orbit direction (target → camera)
  floor: { radiance: 0.12, belowDeg: -48 },
  // vertical: a broad peak where side faces mirror (−12° … −35° across the default framing), so a leg grades top →
  // bottom; base: the band's dimmest value — bright enough that the dimmest face of every part still reads as copper
  band: { lowDeg: -48, highDeg: 6, softDeg: 5, base: 0.5, peakDeg: -18, peakHalfDeg: 16, floorK: 0.6 },
  key: { azDeg: -101, radiance: 0.4, power: 3 }, // (1 + cos(φ − az)) / 2 to that power: one broad lobe
  // four large softbox panels round the horizon, 90° apart (Gaussian in azimuth, tall: they reach up the walls), so a
  // face sweeping ±45° of azimuth along its length always runs from a panel into a gap (the PMREM blur of a rough
  // metal smooths narrower ones away)
  panels: [{ azDeg: -11, halfDeg: 21, radiance: 1.3 }, { azDeg: 79, halfDeg: 21, radiance: 1.4 }, { azDeg: 169, halfDeg: 21, radiance: 1.3 }, { azDeg: -101, halfDeg: 21, radiance: 1.15 }],
  strip: { azDeg: 0, halfDeg: 5, radiance: 0.3 },
  walls: { low: 0.35, high: 0.6, highDeg: 60, tallK: 0.8, tallDeg: 40 },
  top: { halfDeg: 30, radiance: 3.0 },
};
/** the studio sphere the default view projects metal reflections onto: centred on the model, this many × its
 * bounding radius (at least METAL_STUDIO_MIN_R mm) */
export const METAL_STUDIO_SPHERE_K = 1.1;
export const METAL_STUDIO_MIN_R = 600;
/** centre and radius of the studio sphere for a model bounding box (mm) */
export function metalStudioSphere(min: [number, number, number], max: [number, number, number]): [number, number, number, number] {
  const c = [0, 1, 2].map((i) => (min[i] + max[i]) / 2) as [number, number, number], r = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
  return [c[0], c[1], c[2], Math.max(METAL_STUDIO_MIN_R, METAL_STUDIO_SPHERE_K * r)];
}
/**
 * How much of the studio's parallax a part gets, by its largest size (mm): reflections of a part this big are projected
 * from the model's centre (a long band, a leg grade along their length), of a small one from its own origin, so
 * identical small parts in different places draw alike (Gauge r9: the dresser's left and right pulls drew #9e5b0b and
 * #dc8321, ΔE00 17 apart, from one model-centred sphere). Smoothstep between the two sizes; the 3D view stores it per
 * geometry (attribute cuK, with its bounding-box centre cuC) and the shader projects from mix(part centre, sphere
 * centre, cuK) onto a sphere of mix(metalPartRadius, studio radius, cuK). For small parts the pixel's offset from the
 * part's centre along the screen's horizontal is folded (weight 1 − cuK / METAL_PARALLAX_MAX), so a part reflects
 * symmetrically end to end and mirrored pairs match (Gauge r11: every pull was 16 ΔE00 darker at its left end).
 */
export const METAL_PARALLAX_MM = { from: 150, to: 900 };
/** at most this share of the model-centred projection, even for the largest parts: fully model-centred, a band near the
 * studio sphere's wall (rb1's 1067 mm side bands at x = ±1219, sphere radius 1522) mirrored its own radial direction,
 * a gap between the panels, whenever it faced the camera (#733c0f, ΔE00 7–8 from walnut at 34left / 34right); fully
 * part-centred, every long band mirrored the same panel flat (p90−p10 10–27) */
export const METAL_PARALLAX_MAX = 0.6;
export function metalParallaxK(maxDimMm: number): number {
  const t = Math.min(1, Math.max(0, (maxDimMm - METAL_PARALLAX_MM.from) / (METAL_PARALLAX_MM.to - METAL_PARALLAX_MM.from)));
  return METAL_PARALLAX_MAX * t * t * (3 - 2 * t);
}
/** radius of the sphere a small part's reflections are projected onto, × its own largest size: its faces sweep across
 * the studio (a 274 mm Lounge leg drew flat, p90−p10 23–28 of 255, mirroring one direction) and identical parts draw
 * alike; large parts blend to the model's studio sphere by metalParallaxK. Small parts also mirror the camera's view of
 * the model centre rather than their own view ray (extrudeView cuView), so pulls left and right of a perspective view
 * match */
export const METAL_PART_SPHERE = 1.0;
export function metalPartRadius(maxDimMm: number): number { return METAL_PART_SPHERE * Math.max(1, maxDimMm); }
/** where a reflection from world point p in direction r meets the studio sphere, as a direction from its centre (the
 * GLSL in extrudeView does the same) */
export function metalStudioProject(p: [number, number, number], r: [number, number, number], s: [number, number, number, number]): [number, number, number] {
  const o = [p[0] - s[0], p[1] - s[1], p[2] - s[2]], b = o[0] * r[0] + o[1] * r[1] + o[2] * r[2], c = o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - s[3] ** 2;
  const t = -b + Math.sqrt(Math.max(b * b - c, 0)), h = [o[0] + t * r[0], o[1] + t * r[1], o[2] + t * r[2]], L = Math.hypot(h[0], h[1], h[2]) || 1;
  return [h[0] / L, h[1] / L, h[2] / L];
}
const DEG = Math.PI / 180;
/** azimuth (deg, atan2(z, x)) of the default view direction */
export const METAL_STUDIO_VIEW_AZ = Math.atan2(METAL_STUDIO.viewDir[2], METAL_STUDIO.viewDir[0]) / DEG;
/**
 * envMapRotation.y (radians) that keeps the studio camera-relative: three looks the environment up at
 * R_y(rotation)ᵀ · direction, so rotating by (camera yaw − default yaw) maps the current view onto the default one.
 * Yaw in three's sense: R_y(ψ) takes +z to (sin ψ, 0, cos ψ).
 */
export function metalEnvYaw(camDir: [number, number, number]): number {
  const v = METAL_STUDIO.viewDir;
  return Math.atan2(camDir[0], camDir[2]) - Math.atan2(v[0], v[2]);
}
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export function metalStudioRadiance(d: [number, number, number]): number {
  const len = Math.hypot(d[0], d[1], d[2]) || 1, y = Math.max(-1, Math.min(1, d[1] / len));
  const elev = Math.asin(y) / DEG, az = Math.atan2(d[2], d[0]) / DEG;
  const phi = ((az - METAL_STUDIO_VIEW_AZ + 540) % 360) - 180, S = METAL_STUDIO;
  const B = S.band, inBand = smooth((elev - B.lowDeg + B.softDeg) / B.softDeg) * smooth((B.highDeg + B.softDeg - elev) / B.softDeg);
  const strip = Math.abs(((phi - S.strip.azDeg + 540) % 360) - 180) / S.strip.halfDeg;
  const vert = B.floorK + (1 - B.floorK) * Math.exp(-(((elev - B.peakDeg) / B.peakHalfDeg) ** 2));
  const dAz = (a: number) => ((phi - a + 540) % 360) - 180;
  const panels = S.panels.reduce((t, p) => t + p.radiance * Math.exp(-((dAz(p.azDeg) / p.halfDeg) ** 2)), 0);
  const lobes = S.key.radiance * ((1 + Math.cos((phi - S.key.azDeg) * DEG)) / 2) ** S.key.power + panels;
  const band = vert * (B.base + lobes) + (strip < 1 ? S.strip.radiance * (1 - strip * strip) : 0);
  // outside the band: the floor (dark) below, walls with a strong vertical gradient above
  const below = elev < B.lowDeg ? S.floor.radiance : 0;
  // walls: a vertical gradient, and the key / panels as tall softboxes reaching up them (fading out by tallDeg), so a
  // face mirroring just above the horizon (a band seen level, front ortho) still sweeps through them along its length
  const tall = elev > B.highDeg ? S.walls.tallK * (1 - smooth((elev - B.highDeg) / (S.walls.tallDeg - B.highDeg))) * lobes : 0;
  const walls = elev > B.highDeg ? S.walls.low + (S.walls.high - S.walls.low) * Math.min(1, (elev - B.highDeg) / (S.walls.highDeg - B.highDeg)) ** 1.5 + tall : 0;
  let r = inBand * band + (1 - inBand) * (elev < B.lowDeg ? below : walls);
  const topDeg = 90 - elev;
  if (topDeg < S.top.halfDeg) r += S.top.radiance * (1 - (topDeg / S.top.halfDeg) ** 4);
  return r;
}
