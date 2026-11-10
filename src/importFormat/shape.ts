/**
 * maker-cad.import `profile.shape`: a parametric extrusion outline — 1.1 rect / rounded-rect, 1.2 ring / arc / top-rounded
 * (optionally with shape holes) whose numbers can be bound like dimensions (`profile.shape.width` …). The inline
 * `profile.outer` / `holes` stay in the file for 1.0 readers; 1.1 readers regenerate them from the shape.
 */
import type { ExactLoop, ExactProfile } from './model';
import { filletPolygon } from './model';
import type { HoleDef, PartDef, ProfileShape, Pt2 } from './types';
import { arcSegments } from '../tess';

export const SHAPE_SEGMENTS = 8;
/** 1.2 tessellation (the inline outline Bench writes must use the same): a full ring has RING_SEGMENTS points from
 * angle 0 (+x) counter-clockwise; an arc edge (arc band, arched top) is ARC_SEGMENTS straight pieces. */
export const RING_SEGMENTS = 64;
export const ARC_SEGMENTS = 32;
export const SHAPE_KINDS_1_1 = ['rect', 'rounded-rect'] as const;
export const SHAPE_KINDS = ['rect', 'rounded-rect', 'ring', 'arc', 'top-rounded'] as const;
export const knownShape = (s: ProfileShape) => (SHAPE_KINDS as readonly string[]).includes(s.kind);
const H = (s: ProfileShape) => s.height ?? 0;
/** point count of a full ring outline: RING_SEGMENTS, or more for a big ring (chord error under CHORD_TOL_MM) */
export const ringSegments = (s: Pick<ProfileShape, 'width' | 'height'>) => arcSegments(Math.max(s.width, s.height ?? 0) / 2, Math.PI * 2, RING_SEGMENTS);
/** straight pieces of an arc edge of radius R over `angle` rad: ARC_SEGMENTS, or more for the chord tolerance */
export const arcEdgeSegments = (R: number, angle: number) => arcSegments(R, angle, ARC_SEGMENTS);
/** segments of a rounded-rect corner of radius r (quarter circle) */
export const cornerSegments = (r: number, min = SHAPE_SEGMENTS) => arcSegments(r, Math.PI / 2, min);

/** Corner radius actually used (clamped to half the shorter side; rect = 0). */
export function shapeRadius(s: ProfileShape): number {
  return s.kind === 'rounded-rect' ? Math.max(0, Math.min(s.radius ?? 0, s.width / 2, H(s) / 2)) : 0;
}

/** The four corners, counter-clockwise from (−w/2, −h/2) about (cx, cy) — the order Bench's library profiles use. */
export function shapeCorners(s: ProfileShape): Pt2[] {
  const cx = s.cx ?? 0, cy = s.cy ?? 0, w = s.width / 2, h = H(s) / 2;
  return [[cx - w, cy - h], [cx + w, cy - h], [cx + w, cy + h], [cx - w, cy + h]];
}

/** Circle through a chord of `width` with sagitta `rise`: radius, and the centre's offset below the chord. */
function chordCircle(width: number, rise: number): { R: number; drop: number; half: number } {
  const R = (width * width / 4 + rise * rise) / (2 * rise);
  return { R, drop: R - rise, half: Math.asin(Math.min(1, width / 2 / R)) };
}
const arcPts = (c: Pt2, R: number, a0: number, a1: number, n: number): Pt2[] => Array.from({ length: n + 1 }, (_, k) => { const a = a0 + ((a1 - a0) * k) / n; return [c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)] as Pt2; });
/** arc band geometry: centre, outer / inner radius, start / end angle (outer edge ends at (cx ± w/2, cy), apex (cx, cy + rise)) */
function arcBand(s: ProfileShape) {
  const cx = s.cx ?? 0, cy = s.cy ?? 0, { R, drop, half } = chordCircle(s.width, s.rise ?? 0);
  return { c: [cx, cy - drop] as Pt2, R, r: R - (s.thickness ?? 0), a0: Math.PI / 2 - half, a1: Math.PI / 2 + half };
}
/** top-rounded: sides run up to y = cy + h/2 − rise, then a circular arch through (cx, cy + h/2) */
function topArch(s: ProfileShape) {
  const cx = s.cx ?? 0, cy = s.cy ?? 0, w = s.width, rise = s.rise ?? w / 2, { R, drop, half } = chordCircle(w, rise);
  const yS = cy + H(s) / 2 - rise;
  return { c: [cx, yS - drop] as Pt2, R, a0: Math.PI / 2 - half, a1: Math.PI / 2 + half, yS, cx, cy };
}

/** Outer polygon of a shape (no holes). */
function outerPolygon(s: ProfileShape, seg = SHAPE_SEGMENTS): Pt2[] {
  const cx = s.cx ?? 0, cy = s.cy ?? 0;
  if (s.kind === 'ring') { const N = ringSegments(s); return Array.from({ length: N }, (_, k) => { const a = (2 * Math.PI * k) / N; return [cx + (s.width / 2) * Math.cos(a), cy + (H(s) / 2) * Math.sin(a)] as Pt2; }); }
  if (s.kind === 'arc') { const b = arcBand(s), n = arcEdgeSegments(b.R, b.a1 - b.a0); return [...arcPts(b.c, b.R, b.a0, b.a1, n), ...arcPts(b.c, b.r, b.a1, b.a0, n)]; }
  if (s.kind === 'top-rounded') { const t = topArch(s), w = s.width / 2; return [[cx - w, cy - H(s) / 2], [cx + w, cy - H(s) / 2], ...arcPts(t.c, t.R, t.a0, t.a1, arcEdgeSegments(t.R, t.a1 - t.a0))]; }
  const r = shapeRadius(s);
  return filletPolygon(shapeCorners(s), r > 0 ? [r, r, r, r] : undefined, r > 0 ? cornerSegments(r, seg) : seg);
}
/** The band's inner edge of a ring with a thickness (a hole), else nothing. */
function ringInner(s: ProfileShape): ProfileShape | undefined {
  return s.kind === 'ring' && (s.thickness ?? 0) > 0 ? { kind: 'ring', width: s.width - 2 * s.thickness!, height: H(s) - 2 * s.thickness!, cx: s.cx, cy: s.cy } : undefined;
}

/** Display polygon of the shape's outer edge (holes: see resolveProfileShape). */
export function shapePolygon(s: ProfileShape, seg = SHAPE_SEGMENTS): Pt2[] {
  return outerPolygon(s, seg);
}
/** Hole polygons a shape makes: a ring's inner edge, then shape.holes (each hole's own outer edge). */
export function shapeHolePolygons(s: ProfileShape & { holes?: ProfileShape[] }): Pt2[][] {
  const inner = ringInner(s);
  return [...(inner ? [outerPolygon(inner)] : []), ...(s.holes ?? []).filter(knownShape).map((h) => outerPolygon(h))];
}

const lineTo = (to: Pt2) => ({ kind: 'line' as const, to });
/** Exact loop of the outer edge (counter-clockwise); undefined for an ellipse (no exact form: tessellated only). */
export function shapeLoop(s: ProfileShape): ExactLoop | undefined {
  const cx = s.cx ?? 0, cy = s.cy ?? 0;
  if (s.kind === 'ring') {
    if (Math.abs(s.width - H(s)) > 1e-9) return undefined;
    const r = s.width / 2, c: Pt2 = [cx, cy];
    return { start: [cx + r, cy], segs: [{ kind: 'arc', to: [cx - r, cy], center: c }, { kind: 'arc', to: [cx + r, cy], center: c }] };
  }
  if (s.kind === 'arc') {
    const b = arcBand(s), P = (R: number, a: number): Pt2 => [b.c[0] + R * Math.cos(a), b.c[1] + R * Math.sin(a)];
    return { start: P(b.R, b.a0), segs: [{ kind: 'arc', to: P(b.R, b.a1), center: b.c }, lineTo(P(b.r, b.a1)), { kind: 'arc', to: P(b.r, b.a0), center: b.c, cw: true }, lineTo(P(b.R, b.a0))] };
  }
  if (s.kind === 'top-rounded') {
    const t = topArch(s), w = s.width / 2, y0 = cy - H(s) / 2;
    return { start: [cx - w, y0], segs: [lineTo([cx + w, y0]), lineTo([cx + w, t.yS]), { kind: 'arc', to: [cx - w, t.yS], center: t.c }, lineTo([cx - w, y0])] };
  }
  const r = shapeRadius(s), [a, b, c, d] = shapeCorners(s);
  if (r <= 0) return { start: a, segs: [lineTo(b), lineTo(c), lineTo(d), lineTo(a)] };
  return {
    start: [a[0] + r, a[1]],
    segs: [
      lineTo([b[0] - r, b[1]]), { kind: 'arc', to: [b[0], b[1] + r], center: [b[0] - r, b[1] + r] },
      lineTo([c[0], c[1] - r]), { kind: 'arc', to: [c[0] - r, c[1]], center: [c[0] - r, c[1] - r] },
      lineTo([d[0] + r, d[1]]), { kind: 'arc', to: [d[0], d[1] - r], center: [d[0] + r, d[1] - r] },
      lineTo([a[0], a[1] + r]), { kind: 'arc', to: [a[0] + r, a[1]], center: [a[0] + r, a[1] + r] },
    ],
  };
}

type ShapedProfile = { outer: Pt2[]; holes?: HoleDef[]; shape?: ProfileShape & { holes?: ProfileShape[] } };

/** Exact profile of a shaped extrusion (circular ring holes as circles, shape holes as loops; else the inline holes). */
export function shapeExact(profile: ShapedProfile): ExactProfile | undefined {
  const s = profile.shape;
  if (!s || !knownShape(s)) return undefined;
  const outer = shapeLoop(s);
  if (!outer) return undefined;
  const inner = ringInner(s);
  const holes: NonNullable<ExactProfile['holes']> = [];
  if (inner) { if (Math.abs(inner.width - H(inner)) > 1e-9) return undefined; holes.push({ circle: { cx: inner.cx ?? 0, cy: inner.cy ?? 0, diameter: inner.width } }); }
  if (s.holes?.length) {
    for (const h of s.holes.filter(knownShape)) {
      if (h.kind === 'ring' && Math.abs(h.width - H(h)) < 1e-9) { holes.push({ circle: { cx: h.cx ?? 0, cy: h.cy ?? 0, diameter: h.width } }); continue; }
      const l = shapeLoop(h); if (!l) return undefined; holes.push(l);
    }
  } else if (!inner) holes.push(...(profile.holes ?? []).map((h) => (Array.isArray(h) ? { start: h[0], segs: [...h.slice(1), h[0]].map((to) => lineTo(to)) } : { circle: { cx: h.cx, cy: h.cy, diameter: h.diameter } })));
  return { outer, ...(holes.length ? { holes } : {}) };
}

/** Regenerate an extrusion's outline (and shape / ring holes) from its `profile.shape`; other parts come back unchanged. */
export function resolveProfileShape<T extends PartDef>(part: T): T {
  if (part.kind !== 'extrusion' || !part.profile.shape || !knownShape(part.profile.shape)) return part;
  const s = part.profile.shape;
  const next = structuredClone(part) as T & { profile: ShapedProfile };
  next.profile.outer = shapePolygon(s);
  const hp = shapeHolePolygons(s);
  if (hp.length) next.profile.holes = hp;
  return next;
}

const bbox = (pts: Pt2[]) => ({ x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])) });
/** Problems with a shape (validation errors). Unknown kinds are not errors (see shapeNotes). */
export function shapeIssues(s: ProfileShape & { holes?: ProfileShape[] }): string[] {
  const out: string[] = [];
  const one = (x: ProfileShape, at: string) => {
    if (!knownShape(x)) return;
    const need = x.kind === 'arc' ? ['width', 'rise', 'thickness'] : ['width', 'height'];
    for (const k of need) if (!((x as unknown as Record<string, number>)[k] > 0)) out.push(`${at}.${k} must be > 0 for ${x.kind} (${(x as unknown as Record<string, number>)[k]})`);
    if (x.radius !== undefined && !(x.radius >= 0)) out.push(`${at}.radius must be ≥ 0`);
    if (x.kind === 'arc' && x.rise! > 0 && x.width > 0) { if (x.rise! > x.width / 2 + 1e-9) out.push(`${at}.rise ${x.rise} is more than half the chord (${x.width / 2}): use at most a half circle`); else if (x.thickness! >= chordCircle(x.width, x.rise!).R) out.push(`${at}.thickness ${x.thickness} reaches the arc's centre (radius ${chordCircle(x.width, x.rise!).R.toFixed(1)})`); }
    if (x.kind === 'top-rounded' && x.width > 0 && H(x) > 0) { const rise = x.rise ?? x.width / 2; if (!(rise > 0) || rise > x.width / 2 + 1e-9 || rise > H(x)) out.push(`${at}.rise ${rise} must be > 0, ≤ half the width and ≤ the height`); }
    if (x.kind === 'ring' && x.thickness !== undefined && x.width > 0 && H(x) > 0 && !(x.thickness > 0 && 2 * x.thickness < Math.min(x.width, H(x)))) out.push(`${at}.thickness ${x.thickness} must be > 0 and less than half the smaller diameter`);
  };
  one(s, 'profile.shape');
  if (out.length || !knownShape(s)) return out;
  const ob = bbox(outerPolygon(s));
  (s.holes ?? []).forEach((h, i) => {
    one(h, `profile.shape.holes[${i}]`);
    if (!knownShape(h) || out.length) return;
    const hb = bbox(outerPolygon(h));
    if (hb.x0 < ob.x0 - 1e-9 || hb.y0 < ob.y0 - 1e-9 || hb.x1 > ob.x1 + 1e-9 || hb.y1 > ob.y1 + 1e-9) out.push(`profile.shape.holes[${i}] is not inside the shape`);
  });
  return out;
}
/** Things to warn about: unknown kinds (a newer file; the inline outline is used), radius clamping. */
export function shapeNotes(s: ProfileShape & { holes?: ProfileShape[] }): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  for (const [x, at] of [[s, 'profile.shape'], ...(s.holes ?? []).map((h, i) => [h, `profile.shape.holes[${i}]`] as const)] as const) {
    if (!knownShape(x)) out.push({ path: at, message: `kind “${x.kind}” is not known to this Maker CAD (knows ${SHAPE_KINDS.join(', ')}); the inline outline is used` });
    else if (x.kind === 'rounded-rect' && (x.radius ?? 0) > Math.min(x.width, H(x)) / 2) out.push({ path: `${at}.radius`, message: `${x.radius} is more than half the shorter side; clamped to ${Math.min(x.width, H(x)) / 2}` });
  }
  return out;
}
/** The import minor version a shape needs (1 = rect / rounded-rect, 2 = ring / arc / top-rounded). */
export function shapeMinor(s: ProfileShape & { holes?: ProfileShape[] }): number {
  return [s, ...(s.holes ?? [])].some((x) => !(SHAPE_KINDS_1_1 as readonly string[]).includes(x.kind)) ? 2 : 1;
}

/** Part extents sorted largest first (box w/h/d; cylinder diameter/diameter/length; extrusion outline w/h + depth). */
export function sortedDims(p: PartDef): number[] {
  if (p.kind === 'box') return [p.dimensions.width, p.dimensions.height, p.dimensions.depth].sort((a, b) => b - a);
  if (p.kind === 'cylinder') return [p.dimensions.diameter, p.dimensions.diameter, p.dimensions.length].sort((a, b) => b - a);
  const all = [...p.profile.outer, ...(p.profile.loft?.outer ?? [])], xs = all.map((q) => q[0]), ys = all.map((q) => q[1]);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), p.dimensions.depth].sort((a, b) => b - a);
}

/** A part's rotation matrix (row-major 3 × 3): its quaternion when given, else Euler XYZ degrees. */
function rotationOf(p: PartDef): number[][] {
  const q = p.transform.quaternion;
  if (q) { const n = Math.hypot(q.x, q.y, q.z, q.w), x = q.x / n, y = q.y / n, z = q.z / n, w = q.w / n; return [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]; }
  const r = p.transform.rotation ?? { x: 0, y: 0, z: 0 }; const [ax, ay, az] = [r.x, r.y, r.z].map((v) => (v * Math.PI) / 180); const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(az), sz = Math.sin(az);
  return [[cy * cz, -cy * sz, sy], [cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy], [sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy]];
}
/** World axis-aligned box of a part (Euler XYZ degrees, or the quaternion when given). */
export function worldBox(p: PartDef): { min: [number, number, number]; max: [number, number, number] } {
  const pts: [number, number, number][] = [];
  if (p.kind === 'box') { const { width: w, height: h, depth: d } = p.dimensions; for (const a of [-w / 2, w / 2]) for (const b of [-h / 2, h / 2]) for (const c of [-d / 2, d / 2]) pts.push([a, b, c]); }
  else if (p.kind === 'extrusion' && p.profile.loft) { for (const [a, b] of p.profile.outer) pts.push([a, b, -p.dimensions.depth / 2]); for (const [a, b] of p.profile.loft.outer) pts.push([a, b, p.dimensions.depth / 2]); } // 1.3 loft
  else if (p.kind === 'extrusion') for (const [a, b] of p.profile.outer) for (const c of [-p.dimensions.depth / 2, p.dimensions.depth / 2]) pts.push([a, b, c]);
  else { const { diameter: D, length: L, axis = 'y' } = p.dimensions; for (const a of [-D / 2, D / 2]) for (const b of [-D / 2, D / 2]) for (const c of [-L / 2, L / 2]) pts.push(axis === 'x' ? [c, a, b] : axis === 'y' ? [a, c, b] : [a, b, c]); }
  const M = rotationOf(p);
  const P = [p.transform.position.x, p.transform.position.y, p.transform.position.z];
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const v of pts) for (let i = 0; i < 3; i++) { const wv = M[i][0] * v[0] + M[i][1] * v[1] + M[i][2] * v[2] + P[i]; min[i] = Math.min(min[i], wv); max[i] = Math.max(max[i], wv); }
  return { min, max };
}

/** Overall {width, height, depth} of a set of parts (height from the floor, like Bench's checker). */
export function overallOf(parts: PartDef[]): { width: number; height: number; depth: number } | undefined {
  if (!parts.length) return undefined;
  const b = parts.map(worldBox);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { width: r(Math.max(...b.map((x) => x.max[0])) - Math.min(...b.map((x) => x.min[0]))), height: r(Math.max(...b.map((x) => x.max[1]))), depth: r(Math.max(...b.map((x) => x.max[2])) - Math.min(...b.map((x) => x.min[2]))) };
}

/**
 * Parts drawn flush inside another part: an inlay or inset panel (a stone strip let into a side rail) whose box lies
 * within a bigger part's box and shares one of its faces, sunk short of the opposite one (a pocket). The source models
 * the pocket implicitly (the host stays a plain box), so the shared face is coplanar and the host would hide the inlay;
 * the viewport draws these in front (a depth bias). In a host with through-holes (an extrusion with profile holes: a
 * ring band, a frame) a part flush with both faces on every axis it is flush on fills a hole and is not an inlay: the
 * wood core in a one-piece ring band (flush top and bottom, 3 mm in from its sides) was drawn in front of the band, and
 * its walnut edge hid the copper's straight sides (Gauge r10). Nor is a part enclosed by a holed host (its centre in
 * one of the host's holes: a leg end inside a thin copper sleeve, flush with one end of it): the shell shows, the part
 * inside is buried (Gauge r22).
 * Returns inlay id → host id. Pieces with more than `max` parts are skipped (O(n²)).
 */
export function flushInlays(parts: PartDef[], tol = 0.5, max = 1500): Map<string, string> {
  const out = new Map<string, string>();
  if (parts.length > max) return out;
  const bx = parts.map((p) => ({ id: p.id, ...worldBox(p) }));
  const byId = new Map(parts.map((p) => [p.id, p]));
  const hostHoles = new Set(parts.filter((p) => p.kind === 'extrusion' && (p.profile?.holes?.length ?? 0) > 0).map((p) => p.id));
  const vol = (b: (typeof bx)[number]) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]);
  for (const a of bx) {
    for (const h of bx) {
      if (h === a || vol(h) <= vol(a)) continue;
      let inside = true, face = false, pocket = false;
      for (let k = 0; k < 3; k++) {
        if (a.min[k] < h.min[k] - tol || a.max[k] > h.max[k] + tol) { inside = false; break; }
        const lo = Math.abs(a.min[k] - h.min[k]) <= tol, hi = Math.abs(a.max[k] - h.max[k]) <= tol;
        if (lo || hi) face = true;
        if (lo !== hi) pocket = true; // flush with ONE of the host's faces on this axis, sunk short of the other
      }
      // a host with through-holes (a ring band, a frame): a part flush with both its faces is filling a hole, not let in
      if (inside && face && !pocket && hostHoles.has(h.id)) continue;
      // buried by a shell (a sleeve, wrap or band round the part), or a body of the host itself: what shows is the host, the
      // part is never an inlay of it, even when it stops short of one end (Gauge r22: the rb1 r20c leg ends 6 mm short of the
      // 0.56 mm copper sleeve's bottom were drawn in front of it, so the sleeve read as wood). Bench's tags decide first.
      if (inside && face && buriedInShell(byId.get(a.id)!, byId.get(h.id)!, byId)) continue;
      if (inside && face) { out.set(a.id, h.id); break; }
    }
  }
  return out;
}

/**
 * Whether part `a` is buried by, or part of, `h` and so is never an inlay of it. Bench's tags are the primary signal
 * (no wall limit, no centring needed), the geometric rule `inHole` is the fallback for files without them:
 *  1 · `a.ext.bodyOf === h.id`: a is one body of h (a sleeve's closed hem, a prism of a lofted host): part of h;
 *  2 · `a.ext.turnedEndOf` names a leg whose `turnedEndSleeve` (shape.turnedEnd.sleeve) is h: the leg's end block or its foot
 *      inside its sleeve, whatever the sleeve wall (over 6 mm) and wherever the end sits in the hole;
 *  3 · `a.ext.turnedEndOf` (the leg names no sleeve, or another one) and a's centre lies in one of h's holes: buried in h;
 *  4 · otherwise (no tag): `inHole(a, h)`, the thin-shell rule (wall at most SHELL_WALL_MAX_MM, centre in a hole).
 * Rules 3 and 4 need h to be an extrusion with holes (both test it); rules 1 and 2 hold for any host.
 */
export function buriedInShell(a: PartDef, h: PartDef, byId: Map<string, PartDef>): boolean {
  const x = a.ext;
  if (x?.bodyOf === h.id) return true;
  if (x?.turnedEndOf) {
    const leg = byId.get(x.turnedEndOf);
    if (leg?.ext?.turnedEndSleeve === h.id) return true;
    return centreInHole(a, h);
  }
  return inHole(a, h);
}

/** A shell's wall at most this thick (mm) counts as a thin sheet round the part inside it (a 24 ga sleeve is 0.56) */
export const SHELL_WALL_MAX_MM = 6;
/**
 * Whether extrusion `h` is a thin shell round part `a`: `a`'s centre lies in one of `h`'s profile holes (within its
 * depth) and, across the profile, `a` comes within SHELL_WALL_MAX_MM of `h`'s outline on every side (a sleeve, wrap or
 * band; a picture-frame top with wide rails round a stone field is a frame, not a shell).
 */
export function inHole(a: PartDef, h: PartDef): boolean {
  if (h.kind !== 'extrusion' || !h.profile.holes?.length) return false;
  const { l, lo, hi } = holeFrame(a, h);
  if (Math.abs(l[2]) > h.dimensions.depth / 2) return false; // depth check: the centre is within the host's depth
  const ox = h.profile.outer.map((q) => q[0]), oy = h.profile.outer.map((q) => q[1]);
  const wall = Math.max(lo[0] - Math.min(...ox), Math.max(...ox) - hi[0], lo[1] - Math.min(...oy), Math.max(...oy) - hi[1]); // wall measure
  if (wall > SHELL_WALL_MAX_MM) return false; // the cap
  return centreInHole(a, h, l);
}

/** `a`'s centre (`l`) and its profile-plane extent (`lo`, `hi`) in extrusion `h`'s local frame (x, y across the profile, z along its depth) */
function holeFrame(a: PartDef, h: PartDef): { l: number[]; lo: number[]; hi: number[] } {
  const A = worldBox(a), M = rotationOf(h), P = h.transform.position;
  const local = (w: number[]) => { const d = [w[0] - P.x, w[1] - P.y, w[2] - P.z]; return [0, 1, 2].map((i) => M[0][i] * d[0] + M[1][i] * d[1] + M[2][i] * d[2]); }; // Mᵀ · (w − P)
  const l = local([0, 1, 2].map((k) => (A.min[k] + A.max[k]) / 2));
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const x of [A.min[0], A.max[0]]) for (const y of [A.min[1], A.max[1]]) for (const z of [A.min[2], A.max[2]]) { const q = local([x, y, z]); for (const k of [0, 1]) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } }
  return { l, lo, hi };
}

/** whether `a`'s centre lies in one of extrusion `h`'s profile holes (the hole check; no depth or wall test) */
function centreInHole(a: PartDef, h: PartDef, l: number[] = holeFrame(a, h).l): boolean {
  if (h.kind !== 'extrusion' || !h.profile.holes?.length) return false;
  return h.profile.holes.some((hole) => {
    if (!Array.isArray(hole)) return Math.hypot(l[0] - hole.cx, l[1] - hole.cy) < hole.diameter / 2;
    const poly = hole as [number, number][]; let inn = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > l[1]) !== (yj > l[1]) && l[0] < ((xj - xi) * (l[1] - yi)) / (yj - yi) + xi) inn = !inn; } return inn; });
}

/**
 * World offset that moves each flush inlay `mm` out through the face(s) it shares with its host, for renderers
 * without a depth bias (the Blender / Cycles export): the inlay then sits proud by a hair instead of z-fighting.
 */
export function flushInlayNudge(parts: PartDef[], inlays: Map<string, string> = flushInlays(parts), mm = 0.3, tol = 0.5): Map<string, [number, number, number]> {
  const out = new Map<string, [number, number, number]>();
  const byId = new Map(parts.map((p) => [p.id, p]));
  for (const [id, hid] of inlays) {
    const a = byId.get(id), h = byId.get(hid); if (!a || !h) continue;
    const A = worldBox(a), H = worldBox(h), d: [number, number, number] = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const lo = Math.abs(A.min[k] - H.min[k]) <= tol, hi = Math.abs(A.max[k] - H.max[k]) <= tol;
      if (lo !== hi) d[k] = lo ? -mm : mm; // a face shared on one side only (both sides = through-thickness, no direction)
    }
    if (d.some((x) => x)) out.set(id, d);
  }
  return out;
}
