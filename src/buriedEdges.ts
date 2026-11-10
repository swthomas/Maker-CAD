/**
 * Edge lines buried inside another part's solid (Gauge r18b: a dotted dark line ran down the rb1 sleeve corners).
 * The rb1 leg's wood end block (122.8 mm square) sits inside the 0.6 mm copper sleeve; the block's square corner edge is
 * 0.35 mm under the sleeve's rounded outer corner. A 1-px line at a convex corner keeps its depth across its width while
 * the faces beside it recede, so the buried line pokes through in broken dots at any depth precision.
 * Every part edge segment whose body (points at 1 %, 25 %, 50 %, 75 % and 99 % of its length) lies strictly inside
 * (by EPS) another opaque part's solid (box, cylinder or extrusion with its holes) is not drawn. Edges on a shared
 * surface (the block's rims on the sleeve's rims, a box on a box) are not strictly inside and stay.
 */
import * as THREE from 'three';
import type { PartDef } from './importFormat/types';
import { circlePts } from './csg';
import { displayPart, partMatrix } from './parts3d';

export const BURIED_EPS_MM = 0.05;
/** points along a segment that must all be inside: its ends may sit on the solid's surface (the end block's corner
 * edges end on the sleeve's rims), its body may not leave the solid */
const SAMPLES = [0.01, 0.25, 0.5, 0.75, 0.99];
type Pt = { x: number; y: number };
function inPoly(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; }
  return c;
}
function distPoly(p: Pt, poly: Pt[]): number {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i], ex = b.x - a.x, ey = b.y - a.y, L = ex * ex + ey * ey, t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / L)) : 0;
    d = Math.min(d, Math.hypot(p.x - a.x - t * ex, p.y - a.y - t * ey));
  }
  return d;
}
export type Solid = {
  id: string; box: THREE.Box3; inside: (w: THREE.Vector3) => boolean;
  /** the whole planar convex quad (4 world points, in order) is strictly inside the solid: exact, not sampled (box and
   * cylinder are convex, so their corners decide; an extrusion's profile edges and holes must also miss the quad) */
  containsQuad: (q: THREE.Vector3[]) => boolean;
  /** w is inside the solid's oriented local box grown by `margin` mm (holes included: the eye in the sleeve's bore) */
  inBox: (w: THREE.Vector3, margin?: number) => boolean;
  /** w is inside or on the solid (within 0.01 mm): the closed solid, for seams between two solids */
  closed: (w: THREE.Vector3) => boolean;
};
const cross2 = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
/** segments ab and cd touch or cross (collinear overlap counts) */
function segsMeet(a: Pt, b: Pt, c: Pt, d: Pt, e = 1e-9): boolean {
  const d1 = cross2(c, d, a), d2 = cross2(c, d, b), d3 = cross2(a, b, c), d4 = cross2(a, b, d);
  if (((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e))) return true;
  const on = (p: Pt, q: Pt, r: Pt, dd: number) => Math.abs(dd) <= e && Math.min(p.x, q.x) - e <= r.x && r.x <= Math.max(p.x, q.x) + e && Math.min(p.y, q.y) - e <= r.y && r.y <= Math.max(p.y, q.y) + e;
  return on(c, d, a, d1) || on(c, d, b, d2) || on(a, b, c, d3) || on(a, b, d, d4);
}
/** p strictly inside the convex quad q (either winding; false for a degenerate quad) */
function inConvex(p: Pt, q: Pt[]): boolean {
  let s = 0;
  for (let i = 0; i < q.length; i++) { const c = cross2(q[i], q[(i + 1) % q.length], p); if (Math.abs(c) < 1e-9) return false; const sg = Math.sign(c); if (s && sg !== s) return false; s = sg; }
  return true;
}
/** a strictly-inside test for a part's solid in world space, or null for kinds it does not know */
export function solidOf(p0: PartDef, eps = BURIED_EPS_MM): Solid | null {
  // a pocket host (ext.recess) or a part with drawn edge profiles is not its plain solid: an inlay in the pocket, or a
  // line beside a chamfer, can be visible inside the plain shape
  if (p0.ext?.recess?.length || (p0 as { edges?: unknown[] }).edges?.length) return null;
  const p = displayPart(p0), m = partMatrix(p), inv = m.clone().invert(), l = new THREE.Vector3();
  let inside: ((q: THREE.Vector3) => boolean) | null = null, lb: THREE.Box3, region: ((q: Pt[]) => boolean) | null = null;
  if (p.kind === 'box') {
    const { width: w, height: h, depth: d } = p.dimensions;
    lb = new THREE.Box3(new THREE.Vector3(-w / 2, -h / 2, -d / 2), new THREE.Vector3(w / 2, h / 2, d / 2));
    inside = (q) => Math.abs(q.x) < w / 2 - eps && Math.abs(q.y) < h / 2 - eps && Math.abs(q.z) < d / 2 - eps;
  } else if (p.kind === 'cylinder') {
    const r = p.dimensions.diameter / 2, L = p.dimensions.length, ax = p.dimensions.axis ?? 'y';
    const along = (q: THREE.Vector3) => (ax === 'x' ? q.x : ax === 'z' ? q.z : q.y), rad = (q: THREE.Vector3) => (ax === 'x' ? Math.hypot(q.y, q.z) : ax === 'z' ? Math.hypot(q.x, q.y) : Math.hypot(q.x, q.z));
    lb = new THREE.Box3(new THREE.Vector3(-r, -r, -r).setComponent(ax === 'x' ? 0 : ax === 'z' ? 2 : 1, -L / 2), new THREE.Vector3(r, r, r).setComponent(ax === 'x' ? 0 : ax === 'z' ? 2 : 1, L / 2));
    inside = (q) => Math.abs(along(q)) < L / 2 - eps && rad(q) < r - eps;
  } else if (p.kind === 'extrusion' && p.profile?.outer?.length) {
    const outer = p.profile.outer.map(([x, y]) => ({ x, y })), holes = (p.profile.holes ?? []).map((h) => (Array.isArray(h) ? h.map(([x, y]) => ({ x, y })) : circlePts(h.cx, h.cy, h.diameter / 2, 64)));
    const D = p.dimensions.depth, loft = p.profile.loft?.outer?.length === outer.length ? p.profile.loft.outer.map(([x, y]) => ({ x, y })) : null;
    // 1.3 loft: the section at height z is point-wise between outer (−D/2) and loft.outer (+D/2)
    const section = (z: number) => (loft ? outer.map((o, i) => { const t = (z + D / 2) / D; return { x: o.x + (loft[i].x - o.x) * t, y: o.y + (loft[i].y - o.y) * t }; }) : outer);
    lb = new THREE.Box3(); for (const o of [...outer, ...(loft ?? [])]) lb.expandByPoint(new THREE.Vector3(o.x, o.y, 0)); lb.min.z = -D / 2; lb.max.z = D / 2;
    inside = (q) => { if (Math.abs(q.z) >= D / 2 - eps) return false; const pt = { x: q.x, y: q.y }, sec = section(q.z); if (!inPoly(pt, sec) || distPoly(pt, sec) < eps) return false; return !holes.some((h) => inPoly(pt, h) || distPoly(pt, h) < eps); };
    // the quad's projection on the profile plane, its corners already inside: inside the region when no profile edge
    // (outer or hole) meets its outline and no profile vertex lies inside it (a hole wholly inside the quad)
    region = (Q) => [outer, ...(loft ? [loft] : []), ...holes].every((poly) => poly.every((a, i) => { const b = poly[(i + 1) % poly.length]; return !inConvex(a, Q) && Q.every((c, j) => !segsMeet(a, b, c, Q[(j + 1) % Q.length])); }));
  } else return null;
  const box = lb.clone().applyMatrix4(m), test = inside, reg = region;
  const ins = (w: THREE.Vector3) => box.containsPoint(w) && test(l.copy(w).applyMatrix4(inv));
  let cl: Solid | null | undefined;
  return {
    id: p.id, box, inside: ins,
    closed: (w) => { if (cl === undefined) cl = eps > 0 ? solidOf(p0, -0.01) : null; return cl ? cl.inside(w) : ins(w); },
    inBox: (w, margin = 0) => { l.copy(w).applyMatrix4(inv); return l.x >= lb.min.x - margin && l.x <= lb.max.x + margin && l.y >= lb.min.y - margin && l.y <= lb.max.y + margin && l.z >= lb.min.z - margin && l.z <= lb.max.z + margin; },
    containsQuad: (q) => q.every((w) => ins(w)) && (!reg || reg(q.map((w) => { const t = w.clone().applyMatrix4(inv); return { x: t.x, y: t.y }; }))),
  };
}
/** along a segment checked against the union of solids: a point at least every this many mm (a seam or gap narrower than
 * that between two solids that share the edge can slip between samples, and a trimmed piece is kept this much longer on
 * each side so it cannot) */
const UNION_STEP_MM = 1.5;
const UNION_MAX_SAMPLES = 400;
/** with `union`, a segment buried along more than this share of its length is cut back to its uncovered pieces; one buried
 * along less stays whole (a tenon edge half inside its mortise is the depth test's job, as before) */
const UNION_MIN_BURIED = 0.8;
/**
 * keep only the segments (pairs of world points, flat xyz) of part `selfId` that are not buried in another solid.
 * With `union` a segment also goes when every sample along it lies strictly inside *some* solid, not all inside the same
 * one, and a segment buried along 80 % or more of its length is cut back to the pieces that are not (Gauge r18g: the rb1
 * leg's corner cores, whose outer edge runs 1 mm under the corner of the 1.5 mm face slabs: face-zo over one stretch,
 * face-xi over the next, with a 2.6 mm stretch at the foot cap and one at the top that no slab covers, so no single slab
 * held it, the whole 680 mm edge was kept and it poked through as a dotted dark line down the leg corner). innerBoxParts
 * calls it without `union`: whether a part is an inner part stays a one-solid question.
 * `kept` holds whole segments and the cut pieces; `dropped` counts the segments that went entirely, `trimmed` the cut ones.
 */
export function dropBuried(seg: number[], selfId: string, solids: Solid[], union = false): { kept: number[]; dropped: number; trimmed: number } {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), kept: number[] = [];
  const segBox = new THREE.Box3();
  for (let i = 0; i < seg.length; i += 6) { segBox.expandByPoint(a.set(seg[i], seg[i + 1], seg[i + 2])); segBox.expandByPoint(b.set(seg[i + 3], seg[i + 4], seg[i + 5])); }
  const near = solids.filter((s) => s.id !== selfId && s.box.intersectsBox(segBox));
  let dropped = 0, trimmed = 0;
  for (let i = 0; i < seg.length; i += 6) {
    a.set(seg[i], seg[i + 1], seg[i + 2]); b.set(seg[i + 3], seg[i + 4], seg[i + 5]);
    if (near.some((s) => SAMPLES.every((t) => s.inside(c.lerpVectors(a, b, t))))) { dropped++; continue; }
    if (union && near.length > 1) {
      const len = a.distanceTo(b), n = Math.min(UNION_MAX_SAMPLES, Math.max(2, Math.ceil(len / UNION_STEP_MM)));
      // the ends (1 % in), every 40th of the length, and an even grid of at most UNION_STEP_MM, in order along the segment
      const ts = [...SAMPLES, ...Array.from({ length: 39 }, (_, k) => (k + 1) / 40), ...Array.from({ length: n }, (_, k) => 0.01 + (0.98 * k) / (n - 1))].sort((x, y) => x - y);
      const out = ts.map((t) => !near.some((s) => s.inside(c.lerpVectors(a, b, t))));
      const open = out.filter(Boolean).length;
      if (!open) { dropped++; continue; }
      if (open <= (1 - UNION_MIN_BURIED) * ts.length) {
        // pieces: each run of uncovered samples, grown to the covered sample on each side (to the end of the segment where
        // the run touches the first or last sample)
        const m = Math.max(UNION_STEP_MM / len, 0);
        for (let k = 0; k < ts.length; k++) {
          if (!out[k]) continue;
          let e = k; while (e + 1 < ts.length && out[e + 1]) e++;
          const t0 = k === 0 ? 0 : Math.max(0, ts[k] - m), t1 = e === ts.length - 1 ? 1 : Math.min(1, ts[e] + m);
          c.lerpVectors(a, b, t0); kept.push(c.x, c.y, c.z); c.lerpVectors(a, b, t1); kept.push(c.x, c.y, c.z);
          k = e;
        }
        trimmed++; continue;
      }
    }
    for (let k = 0; k < 6; k++) kept.push(seg[i + k]);
  }
  return { kept, dropped, trimmed };
}
