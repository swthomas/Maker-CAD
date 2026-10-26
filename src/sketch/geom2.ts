/** 2D sketch geometry helpers: point roles, arcs, intersections, nearest points, tessellation. */
import { rectBounds } from '../geometry';
import type { ArcShape, LineShape, Point, Shape } from '../types';
import type { CRef, PtRole } from './constraints';

export const TAU = Math.PI * 2;
export const EPS = 1e-7;
export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const mul = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
export const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export const len = (a: Point) => Math.hypot(a.x, a.y);
export const d2 = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = (a: Point): Point => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };
export const perp = (a: Point): Point => ({ x: -a.y, y: a.x });
export const polar = (c: Point, r: number, a: number): Point => ({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
export const angOf = (c: Point, p: Point) => Math.atan2(p.y - c.y, p.x - c.x);
/** Normalise an angle into [a0, a0 + 2π). */
export const wrapFrom = (a: number, a0: number) => { let x = a; while (x < a0) x += TAU; while (x >= a0 + TAU) x -= TAU; return x; };

export function arcStart(a: ArcShape): Point { return polar({ x: a.cx, y: a.cy }, a.r, a.a0); }
export function arcEnd(a: ArcShape): Point { return polar({ x: a.cx, y: a.cy }, a.r, a.a1); }
export function arcMid(a: ArcShape): Point { return polar({ x: a.cx, y: a.cy }, a.r, (a.a0 + a.a1) / 2); }
export function onArcAngle(a: ArcShape, ang: number, tol = 1e-9): boolean { return wrapFrom(ang, a.a0) <= a.a1 + tol; }
/** Normalise a0 into (-π, π] and keep the sweep. */
export function normArc(a: ArcShape): ArcShape {
  let sweep = a.a1 - a.a0;
  while (sweep <= 0) sweep += TAU;
  if (sweep > TAU) sweep = TAU;
  let a0 = a.a0; while (a0 <= -Math.PI) a0 += TAU; while (a0 > Math.PI) a0 -= TAU;
  return { ...a, a0, a1: a0 + sweep };
}

/** Arc through three points (start, any point on the arc, end), or null if they are collinear. */
export function arcThrough(id: string, p0: Point, pm: Point, p1: Point): ArcShape | null {
  const ax = p0.x, ay = p0.y, bx = pm.x, by = pm.y, cx = p1.x, cy = p1.y;
  const dd = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(dd) < 1e-9) return null;
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / dd;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / dd;
  const c = { x: ux, y: uy };
  const r = d2(c, p0);
  const t0 = angOf(c, p0), tm = angOf(c, pm), t1 = angOf(c, p1);
  // CCW from p0 to p1 must pass pm; otherwise the arc runs CCW from p1 to p0.
  const ccw = wrapFrom(tm, t0) < wrapFrom(t1, t0);
  return normArc(ccw ? { id, kind: 'arc', cx: ux, cy: uy, r, a0: t0, a1: wrapFrom(t1, t0) } : { id, kind: 'arc', cx: ux, cy: uy, r, a0: t1, a1: wrapFrom(t0, t1) });
}

/** Rectangle corner points p0..p3 (CCW from the min corner). */
export function rectCorners(s: Extract<Shape, { kind: 'rect' }>): Point[] {
  const b = rectBounds(s);
  return [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }];
}

export function getPoint(s: Shape, pt: PtRole): Point | null {
  switch (s.kind) {
    case 'line': return pt === 'a' ? s.a : pt === 'b' ? s.b : null;
    case 'circle': return pt === 'c' ? { x: s.cx, y: s.cy } : null;
    case 'arc': return pt === 'c' ? { x: s.cx, y: s.cy } : pt === 's' ? arcStart(s) : pt === 'e' ? arcEnd(s) : null;
    case 'rect': { const i = ['p0', 'p1', 'p2', 'p3'].indexOf(pt); return i < 0 ? null : rectCorners(s)[i]; }
  }
}

/** A line-like segment for a curve ref (a line, or a rectangle edge). */
export function segOf(s: Shape, edge?: number): { a: Point; b: Point } | null {
  if (s.kind === 'line') return { a: s.a, b: s.b };
  if (s.kind === 'rect') { const c = rectCorners(s); const i = edge ?? 0; return { a: c[i], b: c[(i + 1) % 4] }; }
  return null;
}
export const refIsLine = (s: Shape | undefined, r: CRef) => !!s && (s.kind === 'line' || (s.kind === 'rect' && r.edge != null));
export const refIsRound = (s: Shape | undefined) => !!s && (s.kind === 'circle' || s.kind === 'arc');

// ——— intersections ———
/** Segment–segment (or infinite lines when `infinite`) intersection: point plus params t (on a→b) and u (on c→d). */
export function lineLine(a: Point, b: Point, c: Point, d: Point): { p: Point; t: number; u: number } | null {
  const r = sub(b, a), s = sub(d, c);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-12) return null;
  const t = cross(sub(c, a), s) / den, u = cross(sub(c, a), r) / den;
  return { p: add(a, mul(r, t)), t, u };
}
/** Line (a→b, infinite) ∩ circle: params t along a→b. */
export function lineCircle(a: Point, b: Point, c: Point, r: number): { p: Point; t: number }[] {
  const dv = sub(b, a), f = sub(a, c);
  const A = dot(dv, dv), B = 2 * dot(f, dv), C = dot(f, f) - r * r;
  const disc = B * B - 4 * A * C;
  if (A < 1e-18 || disc < -1e-9) return [];
  const sq = Math.sqrt(Math.max(0, disc));
  const ts = disc <= 1e-9 ? [-B / (2 * A)] : [(-B - sq) / (2 * A), (-B + sq) / (2 * A)];
  return ts.map((t) => ({ p: add(a, mul(dv, t)), t }));
}
export function circleCircle(c1: Point, r1: number, c2: Point, r2: number): Point[] {
  const d = d2(c1, c2);
  if (d < 1e-12 || d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const m = add(c1, mul(sub(c2, c1), a / d));
  if (h < 1e-9) return [m];
  const o = mul(perp(norm(sub(c2, c1))), h);
  return [add(m, o), sub(m, o)];
}

/** Elementary curves of a shape (a rectangle → 4 segments). */
export type Prim = { k: 'seg'; a: Point; b: Point } | { k: 'circ'; c: Point; r: number } | { k: 'arc'; c: Point; r: number; a0: number; a1: number };
export function prims(s: Shape): Prim[] {
  switch (s.kind) {
    case 'line': return [{ k: 'seg', a: s.a, b: s.b }];
    case 'rect': { const c = rectCorners(s); return c.map((p, i) => ({ k: 'seg' as const, a: p, b: c[(i + 1) % 4] })); }
    case 'circle': return [{ k: 'circ', c: { x: s.cx, y: s.cy }, r: s.r }];
    case 'arc': return [{ k: 'arc', c: { x: s.cx, y: s.cy }, r: s.r, a0: s.a0, a1: s.a1 }];
  }
}
const onPrim = (q: Prim, p: Point, tol = 1e-7): boolean => {
  if (q.k === 'seg') { const t = dot(sub(p, q.a), sub(q.b, q.a)) / Math.max(1e-18, dot(sub(q.b, q.a), sub(q.b, q.a))); return t >= -tol && t <= 1 + tol; }
  if (q.k === 'circ') return true;
  return wrapFrom(angOf(q.c, p), q.a0) <= q.a1 + tol;
};
/** All intersection points of two elementary curves (bounded). */
export function primHits(p: Prim, q: Prim): Point[] {
  let pts: Point[] = [];
  if (p.k === 'seg' && q.k === 'seg') { const h = lineLine(p.a, p.b, q.a, q.b); if (h) pts = [h.p]; }
  else if (p.k === 'seg') { const qc = q as { c: Point; r: number }; pts = lineCircle(p.a, p.b, qc.c, qc.r).map((x) => x.p); }
  else if (q.k === 'seg') pts = lineCircle(q.a, q.b, p.c, p.r).map((x) => x.p);
  else pts = circleCircle(p.c, p.r, q.c, q.r);
  return pts.filter((x) => onPrim(p, x) && onPrim(q, x));
}
export function shapeHits(a: Shape, b: Shape): Point[] {
  const out: Point[] = [];
  for (const p of prims(a)) for (const q of prims(b)) out.push(...primHits(p, q));
  return out;
}

/** Nearest point on a shape's curve(s). */
export function nearestOn(s: Shape, p: Point): { p: Point; d: number } {
  let best = { p: p, d: Infinity };
  for (const q of prims(s)) {
    let c: Point;
    if (q.k === 'seg') { const ab = sub(q.b, q.a); const t = Math.max(0, Math.min(1, dot(sub(p, q.a), ab) / Math.max(1e-18, dot(ab, ab)))); c = add(q.a, mul(ab, t)); }
    else {
      const ang = angOf(q.c, p);
      if (q.k === 'arc' && !(wrapFrom(ang, q.a0) <= q.a1)) { const s0 = polar(q.c, q.r, q.a0), s1 = polar(q.c, q.r, q.a1); c = d2(p, s0) < d2(p, s1) ? s0 : s1; }
      else { const qq = q as { c: Point; r: number }; c = polar(qq.c, qq.r, ang); }
    }
    const d = d2(p, c);
    if (d < best.d) best = { p: c, d };
  }
  return best;
}

/** Polyline through a shape (arcs/circles tessellated at ≤ `segDeg` per segment). */
export function tessellate(s: Shape, segDeg = 5): Point[] {
  if (s.kind === 'line') return [s.a, s.b];
  if (s.kind === 'rect') { const c = rectCorners(s); return [...c, c[0]]; }
  const a0 = s.kind === 'arc' ? s.a0 : 0, a1 = s.kind === 'arc' ? s.a1 : TAU;
  const n = Math.max(2, Math.ceil(((a1 - a0) * 180) / Math.PI / segDeg));
  const out: Point[] = [];
  for (let i = 0; i <= n; i++) out.push(polar({ x: s.cx, y: s.cy }, s.r, a0 + ((a1 - a0) * i) / n));
  return out;
}

/** Ends of an open curve (line: a/b; arc: s/e). */
export function openEnds(s: Shape): { role: PtRole; p: Point }[] {
  if (s.kind === 'line') return [{ role: 'a', p: s.a }, { role: 'b', p: s.b }];
  if (s.kind === 'arc') return [{ role: 's', p: arcStart(s) }, { role: 'e', p: arcEnd(s) }];
  return [];
}

export function lineOf(id: string, a: Point, b: Point, construction?: boolean): LineShape {
  const l: LineShape = { id, kind: 'line', a: { ...a }, b: { ...b } };
  if (construction) l.construction = true;
  return l;
}

export function shapeBox(s: Shape): { x0: number; y0: number; x1: number; y1: number } {
  const pts = s.kind === 'circle' ? [{ x: s.cx - s.r, y: s.cy - s.r }, { x: s.cx + s.r, y: s.cy + s.r }] : tessellate(s, 10);
  return { x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) };
}
