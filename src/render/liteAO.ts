/**
 * Default (lite) view: analytic ambient occlusion from a piece's large box parts (Gauge r38 #17 / r45: a case's back
 * and sides were lit like an open wall, no shading inside). The realistic view keeps its screen-space GTAO; the lite
 * view has no AO pass, so wood looks get a per-fragment occlusion term from the AABBs of up to AO_MAX_BOXES panels:
 * the cosine-weighted solid angle each box covers over the fragment's hemisphere (Iñigo Quílez's box occlusion, for
 * an axis-aligned box), combined as 1 − Π(1 − oᵢ) so a shelf in front of the top is not counted twice. It darkens the indirect (environment) light by AO_K × occlusion and the direct key / rim by
 * AO_DIRECT of that, a cheap stand-in for the shadow the lite view has no map for.
 */
import * as THREE from 'three';

export const AO_MAX_BOXES = 32;
/** indirect-light occlusion strength (1: physical form factor) */
export const AO_K = 0.5;
/** share of the occlusion applied to the direct (key / rim) diffuse light */
export const AO_DIRECT = 0.2;
/** the occlusion is looked up this far (mm) off the surface: a fragment on another box's face plane (a back in its
 * rebate, a shelf on a cleat) is clear of it, and its own box is wholly behind the lifted point */
export const AO_LIFT_MM = 2;
/** a box's two larger sides must be at least this (mm) to occlude: panels, not pulls or pins */
export const AO_MIN_MM = 60;
/** shader uniform capacity for near-gap occluders (not a selection rule — gapBoxes does not truncate) */
export const GAP_MAX_BOXES = 64;
/** a gap occluder darkens a wood face only when its near face is within this many mm in front of the fragment */
export const GAP_MM = 24;
/** occluders flush with or overlapping the face (≤ this mm) cast no near-gap shadow */
export const GAP_MIN_MM = 0.75;
/** strength of the near-gap darkening (0–1); contact / cast stand-in for the lite view's missing shadow maps */
export const GAP_K = 0.88;
/** warm albedo mix in gap darkening; with gN clamped to [0,1], gB stays ≥ 0 (Gauge r103) */
export const GAP_BOUNCE = 0.12;
/** end-block-only bounce; under-bar keeps GAP_BOUNCE so non-end px match 52cc929 (Gauge r108) */
export const GAP_BOUNCE_END = 0.09;
/** under-footprint-only warm floor+lift for pull-edge rms; end wedge stays unfloored (Gauge r106) */
export const GAP_FLOOR = 0.22;
/** deepest-gap warm floor (L*<15 core); restores r107 core L/C without raising end median (Gauge r108) */
export const GAP_CORE_FLOOR = 0.048;
/** RGB tint for gap CORE warm only (Gauge r115). Under-bar floor+lift keep legacy (1.00, 0.70, 0.45)
 * so pull-end mauve / outside-end under-bar px / pull-edge rms stay with master. Was global in try1. */
export const GAP_WARM_HUE = [1.0, 0.62, 0.52] as const;
export const GAP_CORE_GN0 = 0.86;
export const GAP_CORE_GN1 = 0.98;
/** occluder middle side must be under this (mm) — hardware bar/post, not a stile/shelf */
export const GAP_OCC_MID_MM = 20;
/** absolute longest occluder side (mm) for an air-gap candidate (pull bar ~144; rejects 300 bead / 400 stile / 600 shelf) */
export const GAP_OCC_LEN_MM = 148; // retained for tests; AO candidates come from isSupportedPullBar
/** longest occluder side ≤ this fraction of the *receiving* face's longest side */
export const GAP_OCC_FACE_FRAC = 0.28;
/** post-sized: all three AABB sides ≤ this (mm) */
export const GAP_POST_MAX_MM = 20;
/** cast bias (mm): soft cover extends down (−y) and left (−x); never above the bar (Gauge r99) */
export const GAP_CAST_DOWN_MM = 9;
export const GAP_CAST_LEFT_MM = 16; // stronger left past-end (photo 15–21 px)
/** retained; outer soft length. Onset-at-0 removed (r106); inward bridge uses GAP_SEAM_BRIDGE_MM. */
export const GAP_CAST_SOFT_MM = 7.0;
/** mm into the bar past leftPast=0 to bridge the photo-frame light seam at the post (Gauge r111). */
export const GAP_SEAM_BRIDGE_MM = 10.0;
/** vertical falloff length (mm) below the bar bottom — smooth, no plateau (Gauge r100) */
export const GAP_CAST_FALL_MM = 12;
/** left-end extension (mm) past the bar for the end block (photo 15–21 px) */
export const GAP_CAST_END_MM = 22;
/** contact boost right under the bar (narrow zone; mean kept near −22 via GAP_K + fall) */
export const GAP_CAST_CONTACT = 2.45;
/** end-block strength past the bar end (posts get endExt×2.2) */
export const GAP_CAST_END_BLOCK = 2.82;
/**
 * The default view's key light is shadowed by the same boxes (Gauge r47 B: a case top or shelf shades the back below
 * it; the photo's bsv2 bay runs L 22 under the top to 68 lower down, the render sat flat at 54–56). Where a ray from the
 * fragment towards the key hits a box within KEY_SHADOW_MM, the key's direct light keeps 1 − KEY_SHADOW of its strength,
 * averaged over five rays KEY_SHADOW_CONE (radians) apart for a soft edge. Only inside a case: a fragment with a box
 * both straight above and straight below it (a top or shelf over a back, a bottom under it), so legs under a table
 * top and open tops keep their light (Gauge r47 ct6 FR leg, rb1 top). Wood looks only (they carry the AO hook): for
 * wood the photo wins over the JSON colour (Seth, 2026-11-02), stone and metal are unchanged. Tuned on the 13-piece
 * harness: 400 mm darkens the top of the bsv2 bays without reaching the lit middle the photo shows.
 */
export const KEY_SHADOW = 1.0;
export const KEY_SHADOW_CONE = 0.05;
export const KEY_SHADOW_MM = 400;

export type AoBox = { min: number[]; max: number[] };
/** the occluders: axis-aligned box parts (AABB volume ≈ the box's own volume) of at least AO_MIN_MM by AO_MIN_MM,
 * largest face first, at most AO_MAX_BOXES */
export function aoBoxes(items: { box: AoBox; dims?: number[] }[]): AoBox[] {
  const out: { b: AoBox; a: number }[] = [];
  for (const { box, dims } of items) {
    if (!dims) continue;
    const s = box.max.map((v, i) => v - box.min[i]), d = [...dims].sort((p, q) => p - q), e = [...s].sort((p, q) => p - q);
    if (d[1] < AO_MIN_MM) continue;
    if (e.some((v, i) => Math.abs(v - d[i]) > Math.max(1, d[i] * 0.02))) continue; // rotated off the axes: its AABB would over-occlude
    out.push({ b: box, a: d[1] * d[2] });
  }
  return out.sort((p, q) => q.a - p.a).slice(0, AO_MAX_BOXES).map((x) => x.b);
}

/** a fragment's combined occlusion by the boxes (CPU twin of caseAO; tests) */
/** thin-axis panel normal index for a wood AABB */
function thinAxis(w: AoBox): number {
  const size = w.max.map((v, i) => v - w.min[i]);
  let thin = 0; if (size[1] < size[thin]) thin = 1; if (size[2] < size[thin]) thin = 2;
  return thin;
}

function faceOverlap(occ: AoBox, w: AoBox): boolean {
  const thin = thinAxis(w), a1 = (thin + 1) % 3, a2 = (thin + 2) % 3;
  return occ.min[a1] < w.max[a1] - 0.5 && occ.max[a1] > w.min[a1] + 0.5
    && occ.min[a2] < w.max[a2] - 0.5 && occ.max[a2] > w.min[a2] + 0.5;
}

/** clearance (mm) from occluder to one wood face; 0 if flush/overlapping/none */
export function gapClearanceToFace(occ: AoBox, w: AoBox): number {
  if (!faceOverlap(occ, w)) return 0;
  const thin = thinAxis(w);
  if (occ.min[thin] >= w.max[thin] - 0.05) return occ.min[thin] - w.max[thin];
  if (occ.max[thin] <= w.min[thin] + 0.05) return w.min[thin] - occ.max[thin];
  return 0;
}

/** clearance (mm) to the nearest wood face; 0 if flush/overlapping/none */
export function gapClearanceMm(occ: AoBox, woods: AoBox[]): number {
  let best = Infinity;
  for (const w of woods) {
    if (!faceOverlap(occ, w)) continue;
    best = Math.min(best, gapClearanceToFace(occ, w));
  }
  return Number.isFinite(best) ? best : 0;
}

/** stand-off protrusion (mm) of an on-face post onto one wood face */
export function gapProtrusionToFace(occ: AoBox, w: AoBox): number {
  if (!faceOverlap(occ, w)) return 0;
  const thin = thinAxis(w);
  if (Math.abs(occ.min[thin] - w.max[thin]) <= GAP_MIN_MM && occ.max[thin] > w.max[thin] + GAP_MIN_MM)
    return occ.max[thin] - w.max[thin];
  if (Math.abs(occ.max[thin] - w.min[thin]) <= GAP_MIN_MM && occ.min[thin] < w.min[thin] - GAP_MIN_MM)
    return w.min[thin] - occ.min[thin];
  return 0;
}

export function gapProtrusionMm(occ: AoBox, woods: AoBox[]): number {
  let best = 0;
  for (const w of woods) best = Math.max(best, gapProtrusionToFace(occ, w));
  return best;
}

/** receiving face = overlapping wood face that yields the qualifying air gap or protrusion (not any large face) */
export function gapReceivingFace(occ: AoBox, woods: AoBox[]): AoBox | null {
  let best: AoBox | null = null, bestG = Infinity;
  for (const w of woods) {
    const air = gapClearanceToFace(occ, w);
    if (air > GAP_MIN_MM && air <= GAP_MM && air < bestG) { best = w; bestG = air; }
  }
  if (best) return best;
  bestG = Infinity;
  for (const w of woods) {
    const pr = gapProtrusionToFace(occ, w);
    if (pr > GAP_MIN_MM && pr <= GAP_MM && pr < bestG) { best = w; bestG = pr; }
  }
  return best;
}

/** occluder is pull-sized relative to one specific receiving face */
export function gapSmallVsFace(occ: AoBox, face: AoBox): boolean {
  const os = occ.max.map((v, i) => v - occ.min[i]);
  const oMid = [...os].sort((a, b) => a - b)[1], oMax = Math.max(...os);
  if (oMid > GAP_OCC_MID_MM || oMax > GAP_OCC_LEN_MM) return false;
  const thin = thinAxis(face), a1 = (thin + 1) % 3, a2 = (thin + 2) % 3;
  const faceLong = Math.max(face.max[a1] - face.min[a1], face.max[a2] - face.min[a2]);
  return oMax <= faceLong * GAP_OCC_FACE_FRAC;
}

/** post sits under / behind a qualifying bar's footprint at a bar end (Gauge r99) */
export function gapPostSupportsBar(post: AoBox, bars: AoBox[], woods: AoBox[]): boolean {
  const face = gapReceivingFace(post, woods);
  if (!face) return false;
  const thin = thinAxis(face), a1 = (thin + 1) % 3, a2 = (thin + 2) % 3;
  const pr = gapProtrusionToFace(post, face);
  if (pr <= GAP_MIN_MM || pr > GAP_MM) return false;
  for (const bar of bars) {
    const air = gapClearanceToFace(bar, face);
    if (air <= GAP_MIN_MM || !gapSmallVsFace(bar, face)) continue;
    // post must fill the stand-off under the bar (between face and bar), not sit beside it (Gauge r100 L2)
    let fills = false;
    if (Math.abs(post.min[thin] - face.max[thin]) <= GAP_MIN_MM) {
      fills = post.max[thin] >= bar.min[thin] - 2.5 && post.max[thin] <= bar.min[thin] + 1.5;
    } else if (Math.abs(post.max[thin] - face.min[thin]) <= GAP_MIN_MM) {
      fills = post.min[thin] <= bar.max[thin] + 2.5 && post.min[thin] >= bar.max[thin] - 1.5;
    }
    if (!fills) continue;
    // must tuck under the bar end (overlap in both face-parallel axes) — a block 1 mm outside the end fails
    const longAx = (bar.max[a1] - bar.min[a1]) >= (bar.max[a2] - bar.min[a2]) ? a1 : a2;
    const shortAx = longAx === a1 ? a2 : a1;
    const oLong = Math.min(post.max[longAx], bar.max[longAx]) - Math.max(post.min[longAx], bar.min[longAx]);
    const oShort = Math.min(post.max[shortAx], bar.max[shortAx]) - Math.max(post.min[shortAx], bar.min[shortAx]);
    if (oLong < 1 || oShort < 1) continue;
    // at an end: post centre nearer an end than the bar mid
    const pc = (post.min[longAx] + post.max[longAx]) / 2;
    const mid = (bar.min[longAx] + bar.max[longAx]) / 2;
    if (Math.abs(pc - mid) < Math.abs(pc - bar.min[longAx]) && Math.abs(pc - mid) < Math.abs(pc - bar.max[longAx])) continue;
    return true;
  }
  return false;
}

/**
 * Near-gap occluders among parts already approved by isSupportedPullBar (Gauge r104).
 * No separate role/geometry gate here — AO and tint share that function.
 */
export function gapBoxes(items: { box: AoBox; dims?: number[]; role?: string }[], woods: AoBox[] = []): AoBox[] {
  const airBars: AoBox[] = [];
  for (const { box } of items) {
    const face = gapReceivingFace(box, woods);
    if (!face) continue;
    const air = gapClearanceToFace(box, face);
    if (!(air > GAP_MIN_MM && air <= GAP_MM)) continue;
    const os = box.max.map((v, i) => v - box.min[i]);
    if ([...os].sort((a, b) => a - b)[1] <= GAP_OCC_MID_MM) airBars.push(box);
  }
  const out = [...airBars];
  for (const { box } of items) {
    if (out.includes(box)) continue;
    const os = box.max.map((v, i) => v - box.min[i]);
    if (Math.max(...os) > GAP_POST_MAX_MM) continue;
    if (gapPostSupportsBar(box, airBars, woods)) out.push(box);
  }
  return out;
}

export function gapCoverAt(p: number[], n: number[], occ: AoBox): number {
  const c = occ.min.map((v, i) => (v + occ.max[i]) / 2), h = occ.min.map((_, i) => (occ.max[i] - occ.min[i]) / 2);
  const q = p.map((v, i) => v - c[i]);
  if (q.every((v, i) => Math.abs(v) <= h[i] + 0.5)) return 0;
  const along = n.reduce((s, v, i) => s + v * (c[i] - p[i]), 0) - n.reduce((s, v, i) => s + Math.abs(v) * h[i], 0);
  if (along <= GAP_MIN_MM || along > GAP_MM) return 0;
  const nd = Math.hypot(...n) || 1, nn = n.map((v) => v / nd);
  const qn = q.reduce((s, v, i) => s + v * nn[i], 0);
  const lat0 = q.map((v, i) => v - nn[i] * qn);
  if (lat0[1] > h[1] + 0.5) return 0; // above bar: no darkening
  const below = Math.max(0, -lat0[1] - h[1]);
  const leftPastRaw = -lat0[0] - h[0]; // signed: <0 inside bar toward −x (seam bridge)
  const leftPast = Math.max(0, leftPastRaw);
  const rightPast = Math.max(0, lat0[0] - h[0]);
  const isPost = Math.max(h[0], h[1], h[2]) <= 10;
  const endExt = isPost ? GAP_CAST_END_MM * 2.2 : GAP_CAST_END_MM;
  const vertFall = Math.exp(-below / GAP_CAST_FALL_MM);
  const leftFall = Math.exp(-leftPast / endExt);
  const rightFall = Math.exp(-rightPast / (endExt * 0.28));
  const sideFall = leftPast > 0 ? leftFall : rightPast > 0 ? rightFall : 1;
  let cover = vertFall * sideFall;
  // soft body under footprint: keep amplitude near the old soft-box (~1) so mean/depth stay ~−22 / 9–12 px
  if (leftPast <= 0 && rightPast <= 0) cover = Math.max(cover, vertFall * 1.35);
  // stronger left/right bias (photo thirds e.g. −24/−8)
  const leftness = Math.max(0, Math.min(1, 0.5 - 0.5 * (lat0[0] / Math.max(h[0], 1))));
  cover *= 0.55 + 0.90 * leftness;
  const depthLin = Math.max(0, Math.min(1, 1 - along / GAP_MM));
  // softer depth curve than square so under-bar mean stays near −22 with smooth vertical fall
  const depth = depthLin;
  let g = Math.min(1.0, cover) * depth;
  // darker contact line (narrow) — peak after depth so it can exceed the soft mean (Gauge r100)
  if (below < 2.0 && leftPast <= 0 && rightPast <= 0) {
    const peak = GAP_CAST_CONTACT * (1 - below / 2.0) * depthLin;
    g = Math.max(g, Math.min(1.35, peak));
  }
  // end block past left end + inward bridge into the bar (Gauge r111 photo-frame seam ≤5.9).
  // Do not fade endPeak at leftPast≈0 (that was the r106 softstep seam).
  if (leftPastRaw > -GAP_SEAM_BRIDGE_MM && below < h[1] * 2 + 8) {
    const leftFallB = Math.exp(-leftPast / endExt);
    let endPeak = GAP_CAST_END_BLOCK * leftFallB * Math.exp(-below / (GAP_CAST_FALL_MM * 1.35)) * depthLin;
    if (leftPastRaw < 0) {
      const u = (leftPastRaw + GAP_SEAM_BRIDGE_MM) / GAP_SEAM_BRIDGE_MM;
      endPeak *= u * u * (3 - 2 * u);
    }
    g = Math.max(g, Math.min(1.3, endPeak));
  }
  return g;
}




export function caseOcclusion(p: number[], n: number[], boxes: AoBox[]): number {
  let vis = 1;
  for (const b of boxes.slice(0, AO_MAX_BOXES)) vis *= 1 - boxOcclusion(p, n, b.min.map((v, i) => (v + b.max[i]) / 2), b.min.map((v, i) => (b.max[i] - v) / 2));
  return 1 - vis;
}
/** the analytic occlusion of a box (centre c, half size h) at p with unit normal n, 0–1 (CPU twin of the GLSL; tests) */
export function boxOcclusion(p0: number[], n: number[], c: number[], h: number[]): number {
  const p = p0.map((v, i) => v + n[i] * AO_LIFT_MM), q = p.map((v, i) => v - c[i]);
  if (q.every((v, i) => Math.abs(v) <= h[i] + 0.5)) return 0; // on / in this box: its own part
  if (n.reduce((s, v, i) => s + v * (c[i] - p[i]) + Math.abs(v) * h[i], 0) <= 0.5) return 0; // wholly behind the face
  const f = h.map((v, i) => v * Math.sign(q[i] || 1)), s = h.map((v, i) => Math.sign(v - Math.abs(q[i])) || 1);
  const V = [[1, 1, -1], [1, s[0], s[0]], [1, -1, -1], [s[2], s[2], 1], [-1, 1, 1], [s[1], 1, s[1]]].map((m) => { const w = m.map((x, i) => x * f[i] - q[i]), l = Math.hypot(...w) || 1; return w.map((x) => x / l); });
  let o = 0;
  for (let i = 0; i < 6; i++) {
    const a = V[i], b = V[(i + 1) % 6], cr = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...cr);
    if (l < 1e-9) continue;
    o += (n[0] * cr[0] + n[1] * cr[1] + n[2] * cr[2]) / l * Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  }
  return Math.min(1, Math.abs(o) / (2 * Math.PI));
}

/**
 * Near-cavity term (Gauge r51 lighting: the photo's case backs are dark right under a top or shelf and recover within a
 * hand's width; the solid-angle AO above spreads its darkening over the whole bay). From the fragment, rays along the
 * world axes that run along its face (at most four) find the nearest occluding box; each one within CAVITY_MM darkens
 * the light by CAVITY_K × (1 − smoothstep(0, CAVITY_MM, distance)), combined as 1 − Π. Only inside a case (a box
 * straight above and straight below, as for the key shadow) and not on a rail's own faces (the part under the fragment
 * narrower than CAVITY_RAIL_MM on its middle side). Orientation and geometry only; wood looks carry the hook.
 */
export const CAVITY_MM = 60;
export const CAVITY_K = 0.5;
export const CAVITY_RAIL_MM = 100;
/** the light a cavity takes away is partly given back by its walls, which are the same material: the diffuse terms
 *  keep 1 − cN + cN × CAVITY_BOUNCE × albedo, so a shadowed case back under a top or shelf goes deeper in its own
 *  colour rather than greyer (Gauge r54: the photo's top shadow is a saturated red-brown, a* 15). Not in a low bay
 *  (CAVITY_FLOOR_BAY_MM), a closed niche the light barely enters (Gauge r54: v7's bay rear is near black). */
export const CAVITY_BOUNCE = 1.0;
/** a neighbour darkens a face only as far as it stands proud of it: full effect at this depth in front of the face
 *  (a case's shelves and sides, 300+ mm), next to none for a frame rail a few mm proud of a bed's head panel (Gauge r54) */
export const CAVITY_PROUD_MM = 100;
/** a case's side walls see wood across the bay where a back or a floor sees the open front, so their occluded
 *  indirect light is what the case's own walls bounce, twice over: indirect × mix(1, albedo², min(1, occ ×
 *  CASE_BOUNCE_K) × caseSide()) (Gauge r57: bsv2's inner side R read L 42 / a* 9 against the photo's L 22 / a* 20, a
 *  neutral grey-lit wall; r59: one bounce left it a* 10.7 / b* 28.7, too yellow, against the photo's 51°). caseSide()
 *  finds the side walls from the boxes in the piece's own frame, so a piece turned 90° still tints its sides. The
 *  back is left alone (its mid-lit row sits at −4.5%; tinting it pushed that to −15%). */
export const CASE_BOUNCE_K = 1.4;
/** repeated bounces off wood saturate toward its dominant channel: the case-side tint uses albedo^N (red-shifted),
 *  then the tinted indirect light is rescaled to the luminance the albedo² tint gives, so only its hue moves, not its L
 *  (Gauge r60: shaded faces in the photo drop to 51–63° while ours held 70°; tab-2311, tab-relative: inner side R
 *  70.2° → 64.7°, L about held) */
/** …except in a low bay (cavLowBay, CAVITY_FLOOR_BAY_MM): a closed niche the light barely enters has too little
 *  bounce for the shift to build up, so it keeps the albedo² tint (Gauge r61: the shift took v7's right-wall wedge
 *  from ΔE00 2.08 to 2.80 and its bay-rear hue from 45.6° past the photo's 45.0° to 40.2°) */
export const CASE_BOUNCE_N = 6;
/** inside a case = a box straight above and straight below a point this far off the face along its main axis: a
 *  framed side's recessed panel (bsv2: panel face at x 441, shelves stop at 419, its 19–22 mm rails are below
 *  AO_MIN_MM) reads as outside from 2 mm off the face */
export const CASE_PROBE_MM = 40;
/** a side wall's bay is at least this wide (face to the opposite wall): not a drawer side 10 mm off the case side */
export const CASE_BAY_MM = 150;
/** ... and at most this wide: a bed's head post or a settee's arm sees the far side a couch-length away, not a bay */
export const CASE_BAY_MAX_MM = 1000;
/** the wall behind the face: an occluder panel within this much behind it (a side frame's rail 12 mm proud of its
 *  panel still counts; a spindle, a stile or a drawer edge has no panel behind it) */
export const CASE_WALL_MM = 20;
/** ... and the bay's back at least this far behind the probe: a door stile's edge beside its recessed panel sees
 *  the panel a few mm away */
export const CASE_DEPTH_MM = 40;
/** the floor below a face darkens it only in a low bay (ceiling-to-floor through the point, mm): a 155 mm niche, not
 *  a 400 mm bookcase bay, where the key light reaches the floor strip (Gauge r54) */
export const CAVITY_FLOOR_BAY_MM: [number, number] = [250, 300];
/** shared uniforms: box centres and half sizes (world mm), the box count, and the strength (0: off, e.g. realistic) */
export const aoUniforms = {
  aoC: { value: Array.from({ length: AO_MAX_BOXES }, () => new THREE.Vector3()) },
  aoH: { value: Array.from({ length: AO_MAX_BOXES }, () => new THREE.Vector3()) },
  aoN: { value: 0 },
  aoK: { value: 0 },
  gapC: { value: Array.from({ length: GAP_MAX_BOXES }, () => new THREE.Vector3()) },
  gapH: { value: Array.from({ length: GAP_MAX_BOXES }, () => new THREE.Vector3()) },
  gapN: { value: 0 },
};
export function setAoBoxes(boxes: AoBox[]): void {
  boxes.slice(0, AO_MAX_BOXES).forEach((b, i) => {
    aoUniforms.aoC.value[i].set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
    aoUniforms.aoH.value[i].set((b.max[0] - b.min[0]) / 2, (b.max[1] - b.min[1]) / 2, (b.max[2] - b.min[2]) / 2);
  });
  aoUniforms.aoN.value = Math.min(boxes.length, AO_MAX_BOXES);
}
export function setGapBoxes(boxes: AoBox[]): void {
  boxes.slice(0, GAP_MAX_BOXES).forEach((b, i) => {
    aoUniforms.gapC.value[i].set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
    aoUniforms.gapH.value[i].set((b.max[0] - b.min[0]) / 2, (b.max[1] - b.min[1]) / 2, (b.max[2] - b.min[2]) / 2);
  });
  aoUniforms.gapN.value = Math.min(boxes.length, GAP_MAX_BOXES);
}

const GLSL = `
uniform vec3 aoC[ ${AO_MAX_BOXES} ];
uniform vec3 aoH[ ${AO_MAX_BOXES} ];
uniform int aoN;
uniform float aoK;
uniform vec3 gapC[ ${GAP_MAX_BOXES} ];
uniform vec3 gapH[ ${GAP_MAX_BOXES} ];
uniform int gapN;
varying vec3 vAoW;
varying vec3 vAoN;
float aoEdge( vec3 a, vec3 b, vec3 n ) {
	vec3 c = cross( a, b ); float l = length( c );
	return l < 1e-6 ? 0.0 : dot( n, c ) / l * acos( clamp( dot( a, b ), -1.0, 1.0 ) );
}
float aoBox( vec3 p, vec3 n, vec3 c, vec3 h ) {
	vec3 q = p - c;
	if ( all( lessThanEqual( abs( q ), h + 0.5 ) ) ) return 0.0;
	if ( dot( n, c - p ) + dot( abs( n ), h ) <= 0.5 ) return 0.0;
	vec3 f = h * vec3( q.x < 0.0 ? -1.0 : 1.0, q.y < 0.0 ? -1.0 : 1.0, q.z < 0.0 ? -1.0 : 1.0 );
	vec3 d = h - abs( q ), s = vec3( d.x < 0.0 ? -1.0 : 1.0, d.y < 0.0 ? -1.0 : 1.0, d.z < 0.0 ? -1.0 : 1.0 );
	vec3 v0 = normalize( vec3( 1.0, 1.0, -1.0 ) * f - q ), v1 = normalize( vec3( 1.0, s.x, s.x ) * f - q );
	vec3 v2 = normalize( vec3( 1.0, -1.0, -1.0 ) * f - q ), v3 = normalize( vec3( s.z, s.z, 1.0 ) * f - q );
	vec3 v4 = normalize( vec3( -1.0, 1.0, 1.0 ) * f - q ), v5 = normalize( vec3( s.y, 1.0, s.y ) * f - q );
	float o = aoEdge( v0, v1, n ) + aoEdge( v1, v2, n ) + aoEdge( v2, v3, n ) + aoEdge( v3, v4, n ) + aoEdge( v4, v5, n ) + aoEdge( v5, v0, n );
	return min( 1.0, abs( o ) / 6.2831853 );
}
float aoRayHit( vec3 p, vec3 L, float tMax ) {
	vec3 inv = 1.0 / vec3( abs( L.x ) < 1e-5 ? 1e-5 : L.x, abs( L.y ) < 1e-5 ? 1e-5 : L.y, abs( L.z ) < 1e-5 ? 1e-5 : L.z );
	for ( int i = 0; i < ${AO_MAX_BOXES}; i ++ ) {
		if ( i >= aoN ) break;
		vec3 q = p - aoC[ i ], h = aoH[ i ];
		if ( all( lessThanEqual( abs( q ), h + 0.5 ) ) ) continue;
		vec3 t1 = ( -h - q ) * inv, t2 = ( h - q ) * inv, lo = min( t1, t2 ), hi = max( t1, t2 );
		float tn = max( max( lo.x, lo.y ), lo.z ), tf = min( min( hi.x, hi.y ), hi.z );
		if ( tf > max( tn, 0.0 ) && tn < tMax ) return 1.0;
	}
	return 0.0;
}
/** share of the key light blocked at this fragment (0–1); L: world direction to the light */
float keyShadow( vec3 L ) {
	if ( aoK <= 0.0 || aoN == 0 ) return 0.0;
	vec3 n = normalize( vAoN ); if ( dot( n, L ) <= 0.0 ) return 0.0;
	vec3 p = vAoW + n * ${AO_LIFT_MM.toFixed(1)};
	vec3 u = normalize( cross( L, abs( L.y ) < 0.9 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 ) ) ), v = cross( L, u );
	float c = ${KEY_SHADOW_CONE.toFixed(3)};
	float m = ${KEY_SHADOW_MM.toFixed(1)};
	float k = 0.0;
	if ( aoRayHit( p, vec3( 0.0, 1.0, 0.0 ), 1e6 ) * aoRayHit( p, vec3( 0.0, -1.0, 0.0 ), 1e6 ) > 0.0 )
		k = ( aoRayHit( p, L, m ) + aoRayHit( p, normalize( L + u * c ), m ) + aoRayHit( p, normalize( L - u * c ), m ) + aoRayHit( p, normalize( L + v * c ), m ) + aoRayHit( p, normalize( L - v * c ), m ) ) / 5.0;
	// clear-gapped pulls only (CPU gapN==0 when flush); require along > GAP_MIN so 0-gap packets stay dark-free
	float g = 0.0;
	if ( gapN > 0 ) {
		float mg = ${GAP_MM.toFixed(1)} + 8.0;
		vec3 dirs[5]; dirs[0]=L; dirs[1]=normalize(L+u*c); dirs[2]=normalize(L-u*c); dirs[3]=normalize(L+v*c); dirs[4]=normalize(L-v*c);
		for ( int s = 0; s < 5; s ++ ) {
			vec3 dir = dirs[s];
			vec3 inv = 1.0 / vec3( abs( dir.x ) < 1e-5 ? 1e-5 : dir.x, abs( dir.y ) < 1e-5 ? 1e-5 : dir.y, abs( dir.z ) < 1e-5 ? 1e-5 : dir.z );
			for ( int i = 0; i < ${GAP_MAX_BOXES}; i ++ ) {
				if ( i >= gapN ) break;
				vec3 q = p - gapC[ i ], h = gapH[ i ];
				if ( all( lessThanEqual( abs( q ), h + 0.5 ) ) ) continue;
				float along = dot( gapC[ i ] - p, n ) - dot( h, abs( n ) );
				if ( along <= ${GAP_MIN_MM.toFixed(2)} ) continue;
				vec3 t1 = ( -h - q ) * inv, t2 = ( h - q ) * inv, lo = min( t1, t2 ), hi = max( t1, t2 );
				float tn = max( max( lo.x, lo.y ), lo.z ), tf = min( min( hi.x, hi.y ), hi.z );
				if ( tf > max( tn, 0.0 ) && tn < mg ) { g += 1.0; break; }
			}
		}
		g /= 5.0;
	}
	return max( k, g );
}
float aoRayT( vec3 p, vec3 L, vec3 n, out float prot ) {
	prot = 0.0;
	vec3 inv = 1.0 / vec3( abs( L.x ) < 1e-5 ? 1e-5 : L.x, abs( L.y ) < 1e-5 ? 1e-5 : L.y, abs( L.z ) < 1e-5 ? 1e-5 : L.z );
	float best = 1e9;
	for ( int i = 0; i < ${AO_MAX_BOXES}; i ++ ) {
		if ( i >= aoN ) break;
		vec3 q = p - aoC[ i ], h = aoH[ i ];
		if ( all( lessThanEqual( abs( q ), h + 0.5 ) ) ) continue;
		vec3 t1 = ( -h - q ) * inv, t2 = ( h - q ) * inv, lo = min( t1, t2 ), hi = max( t1, t2 );
		float tn = max( max( lo.x, lo.y ), lo.z ), tf = min( min( hi.x, hi.y ), hi.z );
		if ( tf > max( tn, 0.0 ) && max( tn, 0.0 ) < best ) { best = max( tn, 0.0 ); prot = dot( aoC[ i ] - p, n ) + dot( h, abs( n ) ); } // prot: how far the hit box stands in front of the face
	}
	return best;
}
float cavLowBay = 0.0;
float cavNear() {
	if ( aoK <= 0.0 || aoN == 0 ) return 0.0;
	vec3 n = normalize( vAoN ), p = vAoW + n * ${AO_LIFT_MM.toFixed(1)}, p0 = vAoW - n;
	if ( aoRayHit( p, vec3( 0.0, 1.0, 0.0 ), 1e6 ) * aoRayHit( p, vec3( 0.0, -1.0, 0.0 ), 1e6 ) <= 0.0 ) return 0.0; // not inside a case
	for ( int i = 0; i < ${AO_MAX_BOXES}; i ++ ) { // a rail's own faces keep their light
		if ( i >= aoN ) break;
		vec3 h = aoH[ i ];
		if ( all( lessThanEqual( abs( p0 - aoC[ i ] ), h + 0.5 ) ) && 2.0 * ( h.x + h.y + h.z - max( h.x, max( h.y, h.z ) ) - min( h.x, min( h.y, h.z ) ) ) < ${CAVITY_RAIL_MM.toFixed(1)} ) return 0.0;
	}
	vec3 ax[ 6 ]; ax[ 0 ] = vec3( 1.0, 0.0, 0.0 ); ax[ 1 ] = vec3( -1.0, 0.0, 0.0 ); ax[ 2 ] = vec3( 0.0, 1.0, 0.0 ); ax[ 3 ] = vec3( 0.0, -1.0, 0.0 ); ax[ 4 ] = vec3( 0.0, 0.0, 1.0 ); ax[ 5 ] = vec3( 0.0, 0.0, -1.0 );
	float vis = 1.0;
	float pu, pd, tU = aoRayT( p, ax[ 2 ], n, pu ), tD = aoRayT( p, ax[ 3 ], n, pd );
	float floorW = 1.0 - smoothstep( ${CAVITY_FLOOR_BAY_MM[0].toFixed(1)}, ${CAVITY_FLOOR_BAY_MM[1].toFixed(1)}, tU + tD ); // a floor darkens only a low bay
	cavLowBay = floorW;
	for ( int k = 0; k < 6; k ++ ) {
		if ( abs( dot( n, ax[ k ] ) ) > 0.5 ) continue;
		float pr, t = aoRayT( p, ax[ k ], n, pr );
		vis *= mix( 1.0, smoothstep( 0.0, ${CAVITY_MM.toFixed(1)}, t ), smoothstep( 0.0, ${CAVITY_PROUD_MM.toFixed(1)}, pr ) * ( k == 3 ? floorW : 1.0 ) );
	}
	return 1.0 - vis;
}
/** 1 on a case's side wall, else 0, from the boxes alone (no world axis): a face whose main axis is horizontal, with a
 *  point CASE_PROBE_MM into the bay that is in the open, an occluder wall at least CASE_BAY_MM deep within
 *  CASE_WALL_MM behind the face (not a spindle, a stile, a door's edge), a box straight above and below that point, the
 *  opposite wall CASE_BAY_MM–CASE_BAY_MAX_MM across, and a back on exactly one side along the face (a back panel sees
 *  a wall both ways or neither) at least CASE_DEPTH_MM away (Gauge r59: drawer edges, lounge spindles and a bed's
 *  head post picked up the tint) */
float caseSide() {
	if ( aoK <= 0.0 || aoN == 0 ) return 0.0;
	vec3 n = normalize( vAoN ), a = abs( n );
	if ( a.y >= a.x && a.y >= a.z ) return 0.0;
	vec3 ax = a.x >= a.z ? vec3( sign( n.x ), 0.0, 0.0 ) : vec3( 0.0, 0.0, sign( n.z ) );
	vec3 p = vAoW + ax * ${CASE_PROBE_MM.toFixed(1)};
	for ( int i = 0; i < ${AO_MAX_BOXES}; i ++ ) { if ( i >= aoN ) break; if ( all( lessThanEqual( abs( p - aoC[ i ] ), aoH[ i ] + 1.0 ) ) ) return 0.0; }
	vec3 t = cross( ax, vec3( 0.0, 1.0, 0.0 ) );
	float pr, pr2, tW = aoRayT( p, -ax, t, pr );
	aoRayT( p, -ax, -t, pr2 );
	if ( tW > ${(CASE_PROBE_MM + CASE_WALL_MM).toFixed(1)} || pr + pr2 < ${CASE_BAY_MM.toFixed(1)} ) return 0.0;
	if ( aoRayHit( p, vec3( 0.0, 1.0, 0.0 ), 1e6 ) * aoRayHit( p, vec3( 0.0, -1.0, 0.0 ), 1e6 ) <= 0.0 ) return 0.0;
	float tA = aoRayT( vAoW + ax * ${AO_LIFT_MM.toFixed(1)}, ax, ax, pr );
	if ( tA < ${CASE_BAY_MM.toFixed(1)} || tA > ${CASE_BAY_MAX_MM.toFixed(1)} ) return 0.0;
	if ( aoRayHit( p, t, 1e6 ) + aoRayHit( p, -t, 1e6 ) != 1.0 ) return 0.0;
	return min( aoRayT( p, t, t, pr ), aoRayT( p, -t, -t, pr ) ) >= ${CASE_DEPTH_MM.toFixed(1)} ? 1.0 : 0.0;
}
float gapNear() {
	if ( aoK <= 0.0 || gapN == 0 ) return 0.0;
	vec3 n = normalize( vAoN ), p = vAoW + n * ${AO_LIFT_MM.toFixed(1)};
	float g = 0.0;
	for ( int i = 0; i < ${GAP_MAX_BOXES}; i ++ ) {
		if ( i >= gapN ) break;
		vec3 c = gapC[ i ], h = gapH[ i ], q = p - c;
		if ( all( lessThanEqual( abs( q ), h + 0.5 ) ) ) continue;
		float along = dot( c - p, n ) - dot( h, abs( n ) );
		if ( along <= ${GAP_MIN_MM.toFixed(2)} || along > ${GAP_MM.toFixed(1)} ) continue;
		vec3 lat0 = q - n * dot( q, n );
		if ( lat0.y > h.y + 0.5 ) continue; // never above the bar
		float below = max( 0.0, -lat0.y - h.y );
		float leftPastRaw = -lat0.x - h.x;
		float leftPast = max( 0.0, leftPastRaw );
		float rightPast = max( 0.0, lat0.x - h.x );
		float isPost = step( max( h.x, max( h.y, h.z ) ), 10.0 );
		float endExt = mix( ${GAP_CAST_END_MM.toFixed(1)}, ${ (GAP_CAST_END_MM * 2.2).toFixed(1) }, isPost );
		float vertFall = exp( -below / ${GAP_CAST_FALL_MM.toFixed(1)} );
		float leftFall = exp( -leftPast / endExt );
		float rightFall = exp( -rightPast / ( endExt * 0.28 ) );
		float sideFall = leftPast > 0.0 ? leftFall : rightPast > 0.0 ? rightFall : 1.0;
		float cover = vertFall * sideFall;
		if ( leftPast <= 0.0 && rightPast <= 0.0 ) cover = max( cover, vertFall * 1.35 );
		float leftness = clamp( 0.5 - 0.5 * ( lat0.x / max( h.x, 1.0 ) ), 0.0, 1.0 );
		cover *= mix( 0.55, 1.45, leftness );
		float depthLin = clamp( 1.0 - along / ${GAP_MM.toFixed(1)}, 0.0, 1.0 );
		float depth = depthLin;
		float gi = min( 1.0, cover ) * depth;
		if ( below < 2.0 && leftPast <= 0.0 && rightPast <= 0.0 ) {
			float peak = ${GAP_CAST_CONTACT.toFixed(2)} * ( 1.0 - below / 2.0 ) * depthLin;
			gi = max( gi, min( 1.35, peak ) );
		}
		if ( leftPastRaw > -${GAP_SEAM_BRIDGE_MM.toFixed(1)} && below < h.y * 2.0 + 8.0 ) {
			/* inward bridge into the bar fills photo-frame seam at the post (r111); no fade at leftPast≈0 */
			float leftFallB = exp( -leftPast / endExt );
			float endPeak = ${GAP_CAST_END_BLOCK.toFixed(2)} * leftFallB * exp( -below / ${ (GAP_CAST_FALL_MM * 1.35).toFixed(2) } ) * depthLin;
			if ( leftPastRaw < 0.0 ) {
				float u = ( leftPastRaw + ${GAP_SEAM_BRIDGE_MM.toFixed(1)} ) / ${GAP_SEAM_BRIDGE_MM.toFixed(1)};
				endPeak *= u * u * ( 3.0 - 2.0 * u );
			}
			gi = max( gi, min( 1.3, endPeak ) );
		}
		g = max( g, gi );
	}
	return g;
}
/** under-footprint cover only (no end wedge) — drives pull-edge floor/lift (Gauge r106) */
float gapUnder() {
	if ( aoK <= 0.0 || gapN == 0 ) return 0.0;
	vec3 n = normalize( vAoN ), p = vAoW + n * ${AO_LIFT_MM.toFixed(1)};
	float g = 0.0;
	for ( int i = 0; i < ${GAP_MAX_BOXES}; i ++ ) {
		if ( i >= gapN ) break;
		vec3 c = gapC[ i ], h = gapH[ i ], q = p - c;
		if ( all( lessThanEqual( abs( q ), h + 0.5 ) ) ) continue;
		float along = dot( c - p, n ) - dot( h, abs( n ) );
		if ( along <= ${GAP_MIN_MM.toFixed(2)} || along > ${GAP_MM.toFixed(1)} ) continue;
		vec3 lat0 = q - n * dot( q, n );
		if ( lat0.y > h.y + 0.5 ) continue;
		float below = max( 0.0, -lat0.y - h.y );
		float leftPast = max( 0.0, -lat0.x - h.x );
		float rightPast = max( 0.0, lat0.x - h.x );
		if ( leftPast > 0.0 || rightPast > 0.0 ) continue; // footprint only
		float vertFall = exp( -below / ${GAP_CAST_FALL_MM.toFixed(1)} );
		float leftness = clamp( 0.5 - 0.5 * ( lat0.x / max( h.x, 1.0 ) ), 0.0, 1.0 );
		float cover = max( vertFall * 1.35, vertFall ) * mix( 0.55, 1.45, leftness );
		float depthLin = clamp( 1.0 - along / ${GAP_MM.toFixed(1)}, 0.0, 1.0 );
		float gi = min( 1.0, cover ) * depthLin;
		if ( below < 2.0 ) {
			float peak = ${GAP_CAST_CONTACT.toFixed(2)} * ( 1.0 - below / 2.0 ) * depthLin;
			gi = max( gi, min( 1.35, peak ) );
		}
		g = max( g, gi );
	}
	return g;
}
/** bar-end cover only (no posts; leftPast in (0, endExt]) — scopes GAP_BOUNCE_END (Gauge r108) */
float gapEndFace() {
	if ( aoK <= 0.0 || gapN == 0 ) return 0.0;
	vec3 n = normalize( vAoN ), p = vAoW + n * ${AO_LIFT_MM.toFixed(1)};
	float g = 0.0;
	for ( int i = 0; i < ${GAP_MAX_BOXES}; i ++ ) {
		if ( i >= gapN ) break;
		vec3 c = gapC[ i ], h = gapH[ i ], q = p - c;
		if ( all( lessThanEqual( abs( q ), h + 0.5 ) ) ) continue;
		/* posts: max side ≤ 10 — skip so under-bar bounce stays GAP_BOUNCE (r108) */
		if ( max( h.x, max( h.y, h.z ) ) <= 10.0 ) continue;
		float along = dot( c - p, n ) - dot( h, abs( n ) );
		if ( along <= ${GAP_MIN_MM.toFixed(2)} || along > ${GAP_MM.toFixed(1)} ) continue;
		vec3 lat0 = q - n * dot( q, n );
		if ( lat0.y > h.y + 0.5 ) continue;
		float below = max( 0.0, -lat0.y - h.y );
		float leftPast = max( 0.0, -lat0.x - h.x );
		float endExt = ${GAP_CAST_END_MM.toFixed(1)};
		if ( leftPast <= 0.0 || leftPast > endExt * 1.5 || below >= h.y * 2.0 + 8.0 ) continue;
		float leftFall = exp( -leftPast / endExt );
		float depthLin = clamp( 1.0 - along / ${GAP_MM.toFixed(1)}, 0.0, 1.0 );
		float endPeak = ${GAP_CAST_END_BLOCK.toFixed(2)} * leftFall * exp( -below / ${ (GAP_CAST_FALL_MM * 1.35).toFixed(2) } ) * depthLin;
		g = max( g, min( 1.3, endPeak ) );
	}
	return g;
}
float caseAO() {
	if ( aoK <= 0.0 || aoN == 0 ) return 0.0;
	vec3 n = normalize( vAoN ), p = vAoW + n * ${AO_LIFT_MM.toFixed(1)}; float vis = 1.0;
	for ( int i = 0; i < ${AO_MAX_BOXES}; i ++ ) { if ( i >= aoN ) break; vis *= 1.0 - aoBox( p, n, aoC[ i ], aoH[ i ] ); }
	return 1.0 - vis;
}
`;

/** the occlusion hook on a (wood) look's material; same program for every material that has it */
const hooked = new WeakSet<THREE.Material>();
/** End grain (a face across the grain: a rail's end, a leg's foot) soaks up finish and reads darker than the long
 * grain (Gauge r37: the coffee table's end faces read light). Wood looks multiply their albedo by this on faces whose
 * geometry carries endGrain = 1 (grainUV: normals along the grain axis of a part at least END_GRAIN_ASPECT × longer
 * than it is wide). */
export const END_GRAIN = 0.62;
export const END_GRAIN_ASPECT = 1.2;
/** end grain is also less saturated than the long grain (Gauge r47 D: the ct6 rail end, photo #4c3227 (C* 16) against
 * the render's #502e15 (C* 26) at the same L): the share of its chroma it keeps, at the same luminance */
export const END_GRAIN_SAT = 0.6;
/** wood looks: case occlusion (lite view) and darker end grain */
export function withCaseAO(m: THREE.Material): void {
  if (hooked.has(m)) return;
  hooked.add(m);
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    if (sh.fragmentShader.includes('caseAO()')) return; // a clone that copied a hooked onBeforeCompile
    Object.assign(sh.uniforms, aoUniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAoW;\nvarying vec3 vAoN;\nattribute float endGrain;\nvarying float vEndG;').replace('#include <project_vertex>', `#include <project_vertex>
vEndG = endGrain;
vec4 aoP = vec4( transformed, 1.0 ); vec3 aoNo = objectNormal;
#ifdef USE_INSTANCING
aoP = instanceMatrix * aoP; aoNo = mat3( instanceMatrix ) * aoNo;
#endif
vAoW = ( modelMatrix * aoP ).xyz; vAoN = mat3( modelMatrix ) * aoNo;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${GLSL}\nvarying float vEndG;`).replace('#include <color_fragment>', `#include <color_fragment>\n{ float egY = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ); diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( egY ), diffuseColor.rgb, ${END_GRAIN_SAT.toFixed(3)} ), vEndG ) * mix( 1.0, ${END_GRAIN.toFixed(3)}, vEndG ); }`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{ float cN = cavNear() * ${CAVITY_K.toFixed(3)}; vec3 cB = 1.0 - cN + cN * ${CAVITY_BOUNCE.toFixed(3)} * ( 1.0 - cavLowBay ) * diffuseColor.rgb; reflectedLight.indirectDiffuse *= cB; reflectedLight.directDiffuse *= cB; reflectedLight.directSpecular *= 1.0 - cN; }
{ float gN = clamp( gapNear() * ${GAP_K.toFixed(3)}, 0.0, 1.0 ); float uN = clamp( gapUnder() * ${GAP_K.toFixed(3)}, 0.0, 1.0 ); float eN = clamp( gapEndFace() * ${GAP_K.toFixed(3)}, 0.0, 1.0 ); /* bounce END only; coreFloor lifts L*<15 wedge without end-median creep (Gauge r108) */ vec3 dark = vec3( 1.0 - gN ); /* r115: GAP_WARM_HUE on core floor only; under-bar floor+lift keep legacy (1,0.70,0.45) — restores pull-end tint, outside-end under-bar px, pull-edge rms */ vec3 warmHueUnder = vec3( 1.0, 0.70, 0.45 ); vec3 warmHueCore = vec3( ${GAP_WARM_HUE[0].toFixed(2)}, ${GAP_WARM_HUE[1].toFixed(2)}, ${GAP_WARM_HUE[2].toFixed(2)} ); float fw = smoothstep( 0.35, 0.85, uN ); float endW = smoothstep( 0.10, 0.55, eN ); float bounce = mix( ${GAP_BOUNCE.toFixed(3)}, ${GAP_BOUNCE_END.toFixed(3)}, endW ); float coreW = smoothstep( ${GAP_CORE_GN0.toFixed(2)}, ${GAP_CORE_GN1.toFixed(2)}, gN ); vec3 warm = max( gN * bounce * diffuseColor.rgb, vec3( ${GAP_FLOOR.toFixed(3)} ) * warmHueUnder * fw ); warm = max( warm, vec3( ${GAP_CORE_FLOOR.toFixed(3)} ) * warmHueCore * coreW ); vec3 gB = max( dark, warm ); reflectedLight.indirectDiffuse *= gB; reflectedLight.directDiffuse *= gB; reflectedLight.directSpecular *= 1.0 - gN * 0.5; vec3 lift = vec3( 0.145 ) * warmHueUnder * fw * smoothstep( 0.60, 1.0, uN ); reflectedLight.indirectDiffuse = max( reflectedLight.indirectDiffuse, lift ); reflectedLight.directDiffuse = max( reflectedLight.directDiffuse, lift * 0.5 ); }
{ float aoR = caseAO(), aoO = aoR * aoK; reflectedLight.indirectDiffuse *= 1.0 - aoO; { float cw = min( 1.0, aoR * ${CASE_BOUNCE_K.toFixed(3)} ) * caseSide(); if ( cw > 0.0 ) { const vec3 lw = vec3( 0.2126, 0.7152, 0.0722 ); vec3 dc = diffuseColor.rgb, a2 = dc * dc, an = pow( max( dc, vec3( 1e-4 ) ), vec3( ${CASE_BOUNCE_N.toFixed(1)} ) ); an *= dot( a2, lw ) / max( dot( an, lw ), 1e-8 ); vec3 r2 = reflectedLight.indirectDiffuse * mix( vec3( 1.0 ), a2, cw ), rn = reflectedLight.indirectDiffuse * mix( vec3( 1.0 ), an, cw ); rn *= dot( r2, lw ) / max( dot( rn, lw ), 1e-8 ); reflectedLight.indirectDiffuse = mix( rn, r2, cavLowBay ); } } reflectedLight.indirectSpecular *= 1.0 - aoO; reflectedLight.directDiffuse *= 1.0 - aoO * ${AO_DIRECT.toFixed(3)}; }
#if NUM_DIR_LIGHTS > 0
{ float kE = -1.0; vec3 kD = vec3( 0.0, 1.0, 0.0 );
  for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) { float e = dot( directionalLights[ i ].color, vec3( 1.0 ) ); if ( e > kE ) { kE = e; kD = directionalLights[ i ].direction; } }
  float kS = keyShadow( normalize( ( vec4( kD, 0.0 ) * viewMatrix ).xyz ) ) * ${KEY_SHADOW.toFixed(3)};
  reflectedLight.directDiffuse *= 1.0 - kS; reflectedLight.directSpecular *= 1.0 - kS; }
#endif`);
  };
  const key = m.customProgramCacheKey;
  m.customProgramCacheKey = function (this: THREE.Material) { const k = key.call(this).replace(/\|case-ao-[^|]*/g, ''); return `${k}|case-ao-24B${CASE_BOUNCE_N}k${CASE_BOUNCE_K}g`; };
  m.needsUpdate = true;
}
