/**
 * Sketch construction and modify operations (pure: shapes + constraints in, shapes + constraints out).
 * Each returns either an error string written for a person, or the new lists plus the ids it created.
 */
import { createId, type ArcShape, type CircleShape, type LineShape, type Point, type Shape, type Solid } from '../types';
import { newCid, pointRoles, type CRef, type PRef, type PtRole, type SketchConstraint } from './constraints';
import { tessellate,
  add, angOf, arcEnd, arcStart, cross, d2, dot, getPoint, lineCircle, lineLine, lineOf, mul, norm, normArc, openEnds, perp, polar,
  prims, primHits, rectCorners, sub, TAU, wrapFrom,
} from './geom2';

export interface Sk { shapes: Shape[]; constraints: SketchConstraint[]; solids?: Solid[] }
export interface OpResult extends Sk { created: string[]; message?: string }
export type Op = OpResult | string;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const C = (type: SketchConstraint['type'], rest: Record<string, any>): SketchConstraint => ({ cid: newCid(), type, ...rest }) as unknown as SketchConstraint;
const pr = (id: string, pt: PtRole): PRef => ({ id, pt });

// ——— construction ———

/** Regular polygon: `n` sides, centre `c`, first vertex at `v` (circumscribed). Adds a construction circle,
 * point-on-circle and equal-length constraints so it stays regular when edited. */
export function polygon(sk: Sk, c: Point, v: Point, n: number): Op {
  if (!(n >= 3 && n <= 64 && Number.isInteger(n))) return 'A polygon needs a whole number of sides from 3 to 64.';
  const r = d2(c, v);
  if (r < 1e-6) return 'Move the cursor away from the centre to size the polygon.';
  const a0 = angOf(c, v);
  const pts = Array.from({ length: n }, (_, i) => polar(c, r, a0 + (i * TAU) / n));
  const circ: CircleShape = { id: createId('circle'), kind: 'circle', cx: c.x, cy: c.y, r, construction: true };
  const lines = pts.map((p, i) => lineOf(createId('line'), p, pts[(i + 1) % n]));
  const cons: SketchConstraint[] = [];
  lines.forEach((l, i) => {
    cons.push(C('coincident', { p1: pr(l.id, 'b'), p2: pr(lines[(i + 1) % n].id, 'a') }));
    cons.push(C('pointOn', { p: pr(l.id, 'a'), c: { id: circ.id } }));
    if (i) cons.push(C('equal', { c1: { id: lines[0].id }, c2: { id: l.id } }));
  });
  return { shapes: [...sk.shapes, circ, ...lines], constraints: [...sk.constraints, ...cons], solids: sk.solids, created: [circ.id, ...lines.map((l) => l.id)] };
}

/** Slot (stadium) from centre `c1` to centre `c2`, overall width `w`: two tangent arcs + two lines. */
export function slot(sk: Sk, c1: Point, c2: Point, w: number): Op {
  const L = d2(c1, c2);
  if (L < 1e-6) return 'Pick a second centre point away from the first to set the slot length.';
  if (!(w > 0)) return 'The slot width must be more than 0.';
  const r = w / 2;
  const u = norm(sub(c2, c1)), n = perp(u);
  const ang = Math.atan2(u.y, u.x);
  const axis = lineOf(createId('line'), c1, c2, true);
  const arc1: ArcShape = normArc({ id: createId('arc'), kind: 'arc', cx: c1.x, cy: c1.y, r, a0: ang + Math.PI / 2, a1: ang + (3 * Math.PI) / 2 });
  const arc2: ArcShape = normArc({ id: createId('arc'), kind: 'arc', cx: c2.x, cy: c2.y, r, a0: ang - Math.PI / 2, a1: ang + Math.PI / 2 });
  const top = lineOf(createId('line'), add(c2, mul(n, r)), add(c1, mul(n, r)));
  const bot = lineOf(createId('line'), add(c1, mul(n, -r)), add(c2, mul(n, -r)));
  const cons = [
    C('coincident', { p1: pr(arc1.id, 'c'), p2: pr(axis.id, 'a') }), C('coincident', { p1: pr(arc2.id, 'c'), p2: pr(axis.id, 'b') }),
    C('coincident', { p1: pr(arc2.id, 'e'), p2: pr(top.id, 'a') }), C('coincident', { p1: pr(top.id, 'b'), p2: pr(arc1.id, 's') }),
    C('coincident', { p1: pr(arc1.id, 'e'), p2: pr(bot.id, 'a') }), C('coincident', { p1: pr(bot.id, 'b'), p2: pr(arc2.id, 's') }),
    C('tangent', { c1: { id: top.id }, c2: { id: arc1.id } }), C('tangent', { c1: { id: top.id }, c2: { id: arc2.id } }),
    C('tangent', { c1: { id: bot.id }, c2: { id: arc1.id } }), C('equal', { c1: { id: arc1.id }, c2: { id: arc2.id } }),
  ];
  return { shapes: [...sk.shapes, axis, arc1, arc2, top, bot], constraints: [...sk.constraints, ...cons], solids: sk.solids, created: [axis.id, arc1.id, arc2.id, top.id, bot.id] };
}

/** Rectangle → four lines with coincident + H/V constraints; constraints and solids on it follow the lines. */
export function explodeRect(sk: Sk, id: string): OpResult | string {
  const r = sk.shapes.find((s) => s.id === id);
  if (!r || r.kind !== 'rect') return 'That isn’t a rectangle.';
  const c = rectCorners(r);
  const lines = c.map((p, i) => ({ ...lineOf(createId('line'), p, c[(i + 1) % 4]), ...(r.construction ? { construction: true } : {}) }) as LineShape);
  const cons: SketchConstraint[] = [];
  lines.forEach((l, i) => {
    cons.push(C('coincident', { p1: pr(l.id, 'b'), p2: pr(lines[(i + 1) % 4].id, 'a') }));
    cons.push(C(i % 2 ? 'vertical' : 'horizontal', { l: { id: l.id } }));
  });
  const mapP = (p: PRef): PRef => (p.id !== id ? p : pr(lines[Number(p.pt.slice(1))].id, 'a'));
  const mapC = (q: CRef): CRef => (q.id !== id ? q : { id: lines[q.edge ?? 0].id });
  const remapped = sk.constraints.map((k) => {
    const o = structuredClone(k) as unknown as Record<string, unknown>;
    for (const f of ['p', 'p1', 'p2']) if (o[f]) o[f] = mapP(o[f] as PRef);
    for (const f of ['l', 'l1', 'l2', 'c', 'c1', 'c2']) if (o[f]) o[f] = mapC(o[f] as CRef);
    return o as unknown as SketchConstraint;
  });
  const solids = sk.solids?.map((s) => (s.sourceShapeId === id ? { ...s, sourceShapeId: lines[0].id } : s));
  const idx = sk.shapes.indexOf(r);
  const shapes = [...sk.shapes.slice(0, idx), ...lines, ...sk.shapes.slice(idx + 1)];
  return { shapes, constraints: [...remapped, ...cons], solids, created: lines.map((l) => l.id) };
}

// ——— offset ———

type Piece = { s: Shape; rev: boolean };
/** Order connected lines/arcs (from the selection) into a chain: each piece's end meets the next piece's start. */
function chainOf(shapes: Shape[]): { pieces: Piece[]; closed: boolean } | null {
  const left = [...shapes];
  const ends = (p: Piece) => { const e = openEnds(p.s); return p.rev ? [e[1].p, e[0].p] : [e[0].p, e[1].p]; };
  const near = (a: Point, b: Point) => d2(a, b) < 1e-3;
  const pieces: Piece[] = [{ s: left.shift()!, rev: false }];
  let grew = true;
  while (left.length && grew) {
    grew = false;
    for (let i = 0; i < left.length; i++) {
      const e = openEnds(left[i]).map((x) => x.p);
      const tail = ends(pieces[pieces.length - 1])[1], head = ends(pieces[0])[0];
      if (near(e[0], tail)) pieces.push({ s: left[i], rev: false });
      else if (near(e[1], tail)) pieces.push({ s: left[i], rev: true });
      else if (near(e[1], head)) pieces.unshift({ s: left[i], rev: false });
      else if (near(e[0], head)) pieces.unshift({ s: left[i], rev: true });
      else continue;
      left.splice(i, 1);
      grew = true;
      break;
    }
  }
  if (left.length) return null;
  return { pieces, closed: pieces.length > 1 && near(ends(pieces[pieces.length - 1])[1], ends(pieces[0])[0]) };
}

/** Offset one piece by `d` to the left of its walking direction. */
function offsetPiece(p: Piece, d: number): Shape | null {
  const s = p.s;
  if (s.kind === 'line') {
    const [a, b] = p.rev ? [s.b, s.a] : [s.a, s.b];
    const n = mul(perp(norm(sub(b, a))), d);
    const l = lineOf(createId('line'), add(a, n), add(b, n));
    return p.rev ? { ...l, a: l.b, b: l.a } : l;
  }
  if (s.kind === 'arc') {
    // Walking CCW (not reversed) the left side is the centre: radius shrinks.
    const r = s.r + (p.rev ? d : -d);
    if (r <= 1e-6) return null;
    return { ...s, id: createId('arc'), r };
  }
  return null;
}

/**
 * Offset the selected shapes by `dist` (mm) toward `side` (a point on the side you want).
 * Circles/arcs become concentric, rectangles grow/shrink, connected lines/arcs offset as one chain with
 * their corners re-joined.
 */
export function offset(sk: Sk, ids: string[], dist: number, side: Point): Op {
  if (!(dist > 0)) return 'Offset distance must be more than 0.';
  const sel = sk.shapes.filter((s) => ids.includes(s.id));
  if (!sel.length) return 'Select the shape(s) to offset first, then click the side to offset toward.';
  const out: Shape[] = [];
  const cons: SketchConstraint[] = [];
  const singles = sel.filter((s) => s.kind === 'circle' || s.kind === 'rect');
  for (const s of singles) {
    if (s.kind === 'circle') {
      const outside = d2(side, { x: s.cx, y: s.cy }) > s.r;
      const r = s.r + (outside ? dist : -dist);
      if (r <= 1e-6) return `Offsetting ${+dist.toFixed(2)} mm inward would make the circle vanish — use a smaller distance.`;
      out.push({ ...s, id: createId('circle'), r });
    } else {
      const c = rectCorners(s);
      const inside = side.x > c[0].x && side.x < c[2].x && side.y > c[0].y && side.y < c[2].y;
      const k = inside ? -dist : dist;
      const w = s.w + 2 * k, h = s.h + 2 * k;
      if (w <= 0 || h <= 0) return `Offsetting ${+dist.toFixed(2)} mm inward would collapse the rectangle — use a smaller distance.`;
      out.push({ ...s, id: createId('rect'), x: Math.min(s.x, s.x + s.w) - k, y: Math.min(s.y, s.y + s.h) - k, w, h });
    }
  }
  const curves = sel.filter((s) => s.kind === 'line' || s.kind === 'arc');
  if (curves.length) {
    const ch = chainOf(curves);
    if (!ch) return 'Those curves aren’t connected end to end — offset them one at a time, or select one connected chain.';
    // Which side? Compare the side point with the first piece's left normal.
    const p0 = ch.pieces[0];
    const sign = (() => {
      if (ch.closed) {
        // Closed chain: offset outward when the side point is outside the loop, inward when inside.
        const poly = ch.pieces.flatMap((p) => { const t = tessellate(p.s, 5); return p.rev ? t.reverse() : t; });
        let area = 0, inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const a = poly[j], b = poly[i];
          area += cross(a, b);
          if ((a.y > side.y) !== (b.y > side.y) && side.x < ((b.x - a.x) * (side.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
        }
        return inside === area > 0 ? 1 : -1; // left normal points inward on a CCW loop
      }
      const s = p0.s;
      if (s.kind === 'line') { const [a, b] = p0.rev ? [s.b, s.a] : [s.a, s.b]; return cross(sub(b, a), sub(side, a)) >= 0 ? 1 : -1; }
      const arc = s as ArcShape; const inside = d2(side, { x: arc.cx, y: arc.cy }) < arc.r;
      return (inside !== p0.rev) ? 1 : -1;
    })();
    const offs = ch.pieces.map((p) => offsetPiece(p, sign * dist));
    if (offs.some((o) => !o)) return `Offsetting ${+dist.toFixed(2)} mm would make an arc vanish — use a smaller distance or the other side.`;
    const pieces = offs as Shape[];
    // Re-join neighbouring pieces at their (extended) intersection nearest the original joint.
    const n = pieces.length;
    const joints = ch.closed ? n : n - 1;
    for (let i = 0; i < joints; i++) {
      const A = pieces[i], B = pieces[(i + 1) % n];
      const pa = ch.pieces[i], pb = ch.pieces[(i + 1) % n];
      const endA = endOf(A, pa.rev, 1), startB = endOf(B, pb.rev, 0);
      const hit = joinPoint(A, B, mul(add(endA, startB), 0.5));
      if (!hit) continue;
      pieces[i] = withEnd(A, pa.rev, 1, hit);
      pieces[(i + 1) % n] = withEnd(pieces[(i + 1) % n], pb.rev, 0, hit);
    }
    pieces.forEach((p, i) => {
      out.push(p);
      if (i < joints) {
        const q = pieces[(i + 1) % n];
        cons.push(C('coincident', { p1: pr(p.id, endRole(p, ch.pieces[i].rev, 1)), p2: pr(q.id, endRole(q, ch.pieces[(i + 1) % n].rev, 0)) }));
      }
      const orig = ch.pieces[i].s;
      if (orig.kind === 'line' && p.kind === 'line') cons.push(C('parallel', { l1: { id: orig.id }, l2: { id: p.id } }));
    });
  }
  return { shapes: [...sk.shapes, ...out], constraints: [...sk.constraints, ...cons], solids: sk.solids, created: out.map((s) => s.id) };
}
const endRole = (s: Shape, rev: boolean, which: 0 | 1): PtRole => (s.kind === 'line' ? ((which === 1) !== rev ? 'b' : 'a') : (which === 1) !== rev ? 'e' : 's');
const endOf = (s: Shape, rev: boolean, which: 0 | 1): Point => getPoint(s, endRole(s, rev, which))!;
function withEnd(s: Shape, rev: boolean, which: 0 | 1, p: Point): Shape {
  const role = endRole(s, rev, which);
  if (s.kind === 'line') return role === 'a' ? { ...s, a: p } : { ...s, b: p };
  if (s.kind === 'arc') {
    const a = angOf({ x: s.cx, y: s.cy }, p);
    return role === 's' ? normArc({ ...s, a0: a, a1: wrapFrom(s.a1, a) }) : normArc({ ...s, a1: wrapFrom(a, s.a0) });
  }
  return s;
}
/** Intersection of two (extended) pieces nearest `near`. */
function joinPoint(A: Shape, B: Shape, near: Point): Point | null {
  const cands: Point[] = [];
  const asLine = (s: Shape) => (s.kind === 'line' ? s : null);
  const asCirc = (s: Shape) => (s.kind === 'arc' ? { c: { x: s.cx, y: s.cy }, r: s.r } : null);
  const la = asLine(A), lb = asLine(B), ca = asCirc(A), cb = asCirc(B);
  if (la && lb) { const h = lineLine(la.a, la.b, lb.a, lb.b); if (h) cands.push(h.p); }
  else if (la && cb) cands.push(...lineCircle(la.a, la.b, cb.c, cb.r).map((x) => x.p));
  else if (ca && lb) cands.push(...lineCircle(lb.a, lb.b, ca.c, ca.r).map((x) => x.p));
  else if (ca && cb) cands.push(...primHits({ k: 'circ', c: ca.c, r: ca.r }, { k: 'circ', c: cb.c, r: cb.r }));
  cands.sort((p, q) => d2(p, near) - d2(q, near));
  return cands[0] ?? null;
}

// ——— trim / extend ———

/** Parameter of point p along a shape: line t ∈ [0,1], arc/circle angle from a0. */
function param(s: Shape, p: Point): number {
  if (s.kind === 'line') { const ab = sub(s.b, s.a); return dot(sub(p, s.a), ab) / Math.max(1e-18, dot(ab, ab)); }
  if (s.kind === 'arc') return wrapFrom(angOf({ x: s.cx, y: s.cy }, p), s.a0) - s.a0;
  if (s.kind === 'circle') return wrapFrom(angOf({ x: s.cx, y: s.cy }, p), 0);
  return 0;
}

/** Cut points of `s` by every other non-identical shape. */
function cutters(sk: Sk, s: Shape): { p: Point; by: string }[] {
  const out: { p: Point; by: string }[] = [];
  for (const o of sk.shapes) {
    if (o.id === s.id) continue;
    for (const a of prims(s)) for (const b of prims(o)) for (const p of primHits(a, b)) out.push({ p, by: o.id });
  }
  return out;
}

/** Remove the piece of shape `id` between its nearest intersections on either side of `pick`. */
export function trim(sk: Sk, id: string, pick: Point): Op {
  let s = sk.shapes.find((x) => x.id === id);
  if (!s) return 'Click the part of a curve you want to trim away.';
  let base: Sk = sk;
  if (s.kind === 'rect') {
    const ex = explodeRect(sk, s.id);
    if (typeof ex === 'string') return ex;
    base = ex;
    const c = rectCorners(s);
    let best = 0, bd = Infinity;
    for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; const t = Math.max(0, Math.min(1, dot(sub(pick, a), sub(b, a)) / dot(sub(b, a), sub(b, a)))); const dd = d2(pick, add(a, mul(sub(b, a), t))); if (dd < bd) { bd = dd; best = i; } }
    s = base.shapes.find((x) => x.id === ex.created[best])!;
  }
  const hits = cutters(base, s);
  const tp = param(s, pick);
  const others = (shapes: Shape[]) => base.shapes.filter((x) => x.id !== s!.id).concat(shapes);
  const keepCons = (alive: Shape[], dropRoles: PtRole[]) => base.constraints.filter((k) => {
    const o = k as unknown as Record<string, PRef | CRef | undefined>;
    const refs = ['p', 'p1', 'p2', 'l', 'l1', 'l2', 'c', 'c1', 'c2'].map((f) => o[f]).filter(Boolean) as (PRef | CRef)[];
    return refs.every((r) => r.id !== s!.id ? true : alive.some((a) => a.id === s!.id) && !('pt' in r && dropRoles.includes((r as PRef).pt)));
  });
  const del = (): OpResult => ({ shapes: others([]), constraints: keepCons([], []), solids: base.solids?.filter((x) => x.sourceShapeId !== s!.id), created: [], message: 'Nothing crosses it there, so the whole curve was removed.' });
  if (s.kind === 'line') {
    const ts = [...new Set(hits.map((h) => +param(s!, h.p).toFixed(9)))].filter((t) => t > 1e-6 && t < 1 - 1e-6).sort((a, b) => a - b);
    const lo = Math.max(0, ...ts.filter((t) => t < tp)), hi = Math.min(1, ...ts.filter((t) => t > tp));
    if (lo === 0 && hi === 1) return del();
    const at = (t: number) => add(s!.a, mul(sub((s as LineShape).b, (s as LineShape).a), t));
    const by = (t: number) => hits.find((h) => Math.abs(param(s!, h.p) - t) < 1e-6)?.by;
    const pieces: LineShape[] = [];
    const cons: SketchConstraint[] = [];
    if (lo > 0) { const l = { ...s, b: at(lo) }; pieces.push(l); const b = by(lo); if (b) cons.push(C('pointOn', { p: pr(l.id, 'b'), c: curveRefNear(base, b, at(lo)) })); }
    if (hi < 1) { const l = { ...s, id: lo > 0 ? createId('line') : s.id, a: at(hi) }; pieces.push(l); const b = by(hi); if (b) cons.push(C('pointOn', { p: pr(l.id, 'a'), c: curveRefNear(base, b, at(hi)) })); }
    // Constraints on the cut-away end(s) go; line-level ones stay with the piece that kept the id.
    const drop: PtRole[] = [...(hi < 1 ? (lo > 0 ? [] : ['a' as PtRole]) : ['b' as PtRole])];
    const keep = keepCons(pieces, lo > 0 && hi < 1 ? ['b'] : drop).filter((k) => !(lo > 0 && hi < 1 && (k.type === 'length')));
    return { shapes: replaceAt(base.shapes, s.id, pieces), constraints: [...keep, ...cons], solids: base.solids, created: pieces.map((p) => p.id) };
  }
  if (s.kind === 'circle' || s.kind === 'arc') {
    const span = s.kind === 'arc' ? s.a1 - s.a0 : TAU;
    const as = [...new Set(hits.map((h) => +param(s!, h.p).toFixed(9)))].filter((a) => (s!.kind === 'circle' ? true : a > 1e-6 && a < span - 1e-6)).sort((a, b) => a - b);
    const base0 = s.kind === 'arc' ? s.a0 : 0;
    const c = { x: s.cx, y: s.cy };
    if (s.kind === 'circle') {
      if (as.length < 2) return del();
      const after = as.find((a) => a > tp) ?? as[0] + TAU, before = [...as].reverse().find((a) => a < tp) ?? as[as.length - 1] - TAU;
      // Keep the arc from `after` round to `before` (+2π).
      const arc: ArcShape = normArc({ id: s.id, kind: 'arc', cx: s.cx, cy: s.cy, r: s.r, a0: after, a1: before + TAU, ...(s.construction ? { construction: true } : {}) });
      const keep = keepCons([arc], []).filter((k) => !(k.type === 'diameter'));
      return { shapes: replaceAt(base.shapes, s.id, [arc]), constraints: [...keep, ...endOnCons(base, arc, hits)], solids: base.solids, created: [arc.id] };
    }
    const lo = Math.max(0, ...as.filter((a) => a < tp)), hi = Math.min(span, ...as.filter((a) => a > tp));
    if (lo === 0 && hi === span) return del();
    const pieces: ArcShape[] = [];
    if (lo > 0) pieces.push({ ...s, a1: base0 + lo });
    if (hi < span) pieces.push({ ...s, id: lo > 0 ? createId('arc') : s.id, a0: base0 + hi });
    void c;
    const keep = keepCons(pieces, lo > 0 && hi < span ? ['e'] : hi < span ? ['s'] : ['e']);
    return { shapes: replaceAt(base.shapes, s.id, pieces), constraints: [...keep, ...pieces.flatMap((p) => endOnCons(base, p, hits))], solids: base.solids, created: pieces.map((p) => p.id) };
  }
  return 'Trim works on lines, arcs, circles and rectangles.';
}
function endOnCons(sk: Sk, arc: ArcShape, hits: { p: Point; by: string }[]): SketchConstraint[] {
  const out: SketchConstraint[] = [];
  for (const [role, p] of [['s', arcStart(arc)], ['e', arcEnd(arc)]] as const) {
    const h = hits.find((x) => d2(x.p, p) < 1e-6);
    if (h) out.push(C('pointOn', { p: pr(arc.id, role), c: curveRefNear(sk, h.by, p) }));
  }
  return out;
}
/** Curve ref for shape `id` near p (picks the rectangle edge). */
function curveRefNear(sk: Sk, id: string, p: Point): CRef {
  const s = sk.shapes.find((x) => x.id === id)!;
  if (s.kind !== 'rect') return { id };
  const c = rectCorners(s);
  let best = 0, bd = Infinity;
  for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; const t = Math.max(0, Math.min(1, dot(sub(p, a), sub(b, a)) / dot(sub(b, a), sub(b, a)))); const dd = d2(p, add(a, mul(sub(b, a), t))); if (dd < bd) { bd = dd; best = i; } }
  return { id, edge: best };
}
const replaceAt = (shapes: Shape[], id: string, next: Shape[]) => { const i = shapes.findIndex((s) => s.id === id); return [...shapes.slice(0, i), ...next, ...shapes.slice(i + 1)]; };

/** Extend the end of a line/arc nearest `pick` to the next curve it would hit. */
export function extend(sk: Sk, id: string, pick: Point): Op {
  const s = sk.shapes.find((x) => x.id === id);
  if (!s || (s.kind !== 'line' && s.kind !== 'arc')) return 'Extend works on lines and arcs — click near the end you want to lengthen.';
  const ends = openEnds(s);
  const end = d2(pick, ends[0].p) < d2(pick, ends[1].p) ? ends[0] : ends[1];
  let best: { p: Point; by: string; k: number } | null = null;
  for (const o of sk.shapes) {
    if (o.id === s.id) continue;
    for (const q of prims(o)) {
      let cands: { p: Point; k: number }[] = [];
      if (s.kind === 'line') {
        const [from, to] = end.role === 'b' ? [s.a, s.b] : [s.b, s.a];
        const hitsL = q.k === 'seg' ? [lineLine(from, to, q.a, q.b)].filter((h) => h && h.u >= -1e-9 && h.u <= 1 + 1e-9).map((h) => ({ p: h!.p, t: h!.t })) : lineCircle(from, to, q.c, q.r).filter((h) => q.k === 'circ' || wrapFrom(angOf(q.c, h.p), q.a0) <= q.a1 + 1e-9);
        cands = hitsL.filter((h) => h.t > 1 + 1e-9).map((h) => ({ p: h.p, k: h.t }));
      } else {
        const full = { k: 'circ' as const, c: { x: s.cx, y: s.cy }, r: s.r };
        for (const p of primHits(full, q)) {
          const a = angOf(full.c, p);
          const k = end.role === 'e' ? wrapFrom(a, s.a1) - s.a1 : s.a0 - (wrapFrom(a, s.a0 - TAU + 1e-12));
          if (k > 1e-9 && k < TAU - (s.a1 - s.a0)) cands.push({ p, k });
        }
      }
      for (const c of cands) if (!best || c.k < best.k) best = { ...c, by: o.id };
    }
  }
  if (!best) return 'There’s nothing in that direction to extend to.';
  let next: Shape;
  if (s.kind === 'line') next = end.role === 'a' ? { ...s, a: best.p } : { ...s, b: best.p };
  else { const a = angOf({ x: s.cx, y: s.cy }, best.p); next = end.role === 'e' ? normArc({ ...s, a1: wrapFrom(a, s.a1) }) : normArc({ ...s, a0: a, a1: wrapFrom(s.a1, a) }); }
  const cons = sk.constraints.filter((k) => !(k.type === 'length' && 'l' in k && k.l.id === s.id));
  cons.push(C('pointOn', { p: pr(s.id, end.role), c: curveRefNear(sk, best.by, best.p) }));
  return { shapes: replaceAt(sk.shapes, s.id, [next]), constraints: cons, solids: sk.solids, created: [] };
}

// ——— fillet / chamfer ———

/** Two lines meeting at the corner nearest `pick` (rectangles are exploded first). */
function corner(sk: Sk, pick: Point, tol: number): { sk: Sk; l1: LineShape; e1: 'a' | 'b'; l2: LineShape; e2: 'a' | 'b'; p: Point } | string {
  let base = sk;
  const rect = sk.shapes.find((s) => s.kind === 'rect' && rectCorners(s).some((c) => d2(c, pick) <= tol));
  if (rect) { const ex = explodeRect(sk, rect.id); if (typeof ex === 'string') return ex; base = ex; }
  const ends: { l: LineShape; e: 'a' | 'b'; p: Point }[] = [];
  for (const s of base.shapes) if (s.kind === 'line' && !s.construction) for (const e of ['a', 'b'] as const) if (d2(s[e], pick) <= tol) ends.push({ l: s, e, p: s[e] });
  ends.sort((x, y) => d2(x.p, pick) - d2(y.p, pick));
  const first = ends[0];
  const second = first && ends.find((x) => x.l.id !== first.l.id && d2(x.p, first.p) < 1e-3);
  if (!first || !second) return 'Click right on a corner where two lines meet.';
  return { sk: base, l1: first.l, e1: first.e, l2: second.l, e2: second.e, p: first.p };
}

const dropCornerCons = (cons: SketchConstraint[], a: PRef, b: PRef) => cons.filter((k) => !(k.type === 'coincident' && [k.p1, k.p2].every((q) => [a, b].some((r) => r.id === q.id && r.pt === q.pt))));

/** Round the corner nearest `pick` with radius r: trims both lines, adds a tangent arc + radius dimension. */
export function fillet(sk: Sk, pick: Point, r: number, tol = 3): Op {
  if (!(r > 0)) return 'Fillet radius must be more than 0.';
  const cn = corner(sk, pick, tol);
  if (typeof cn === 'string') return cn;
  const { l1, e1, l2, e2, p } = cn;
  const o1 = e1 === 'a' ? l1.b : l1.a, o2 = e2 === 'a' ? l2.b : l2.a;
  const u1 = norm(sub(o1, p)), u2 = norm(sub(o2, p));
  const theta = Math.acos(Math.max(-1, Math.min(1, dot(u1, u2))));
  if (theta < 1e-3 || Math.PI - theta < 1e-3) return 'Those lines are in a straight line — there’s no corner to round.';
  const t = r / Math.tan(theta / 2);
  if (t > d2(p, o1) - 1e-6 || t > d2(p, o2) - 1e-6) return `R${+r.toFixed(2)} is too big for these lines (needs ${+t.toFixed(1)} mm of each) — try a smaller radius.`;
  const T1 = add(p, mul(u1, t)), T2 = add(p, mul(u2, t));
  const bis = norm(add(u1, u2));
  const c = add(p, mul(bis, r / Math.sin(theta / 2)));
  const a1 = angOf(c, T1), a2 = angOf(c, T2);
  const ccw12 = wrapFrom(a2, a1) - a1 < Math.PI;
  const arc: ArcShape = normArc({ id: createId('arc'), kind: 'arc', cx: c.x, cy: c.y, r, a0: ccw12 ? a1 : a2, a1: ccw12 ? wrapFrom(a2, a1) : wrapFrom(a1, a2) });
  const [r1, r2]: PtRole[] = ccw12 ? ['s', 'e'] : ['e', 's'];
  const n1 = { ...l1, [e1]: T1 } as LineShape, n2 = { ...l2, [e2]: T2 } as LineShape;
  let shapes = replaceAt(cn.sk.shapes, l1.id, [n1]);
  shapes = replaceAt(shapes, l2.id, [n2]);
  shapes.splice(shapes.indexOf(n2) + 1, 0, arc);
  const cons = dropCornerCons(cn.sk.constraints, pr(l1.id, e1), pr(l2.id, e2));
  cons.push(
    C('coincident', { p1: pr(l1.id, e1), p2: pr(arc.id, r1) }), C('coincident', { p1: pr(l2.id, e2), p2: pr(arc.id, r2) }),
    C('tangent', { c1: { id: l1.id }, c2: { id: arc.id } }), C('tangent', { c1: { id: l2.id }, c2: { id: arc.id } }),
    C('radius', { c: { id: arc.id }, value: r }),
  );
  return { shapes, constraints: cons.filter((k) => !(k.type === 'length' && 'l' in k && (k.l.id === l1.id || k.l.id === l2.id))), solids: cn.sk.solids, created: [arc.id] };
}

/** Bevel the corner nearest `pick`: cuts `dist` back along each line and joins with a straight line. */
export function chamfer(sk: Sk, pick: Point, dist: number, tol = 3): Op {
  if (!(dist > 0)) return 'Chamfer distance must be more than 0.';
  const cn = corner(sk, pick, tol);
  if (typeof cn === 'string') return cn;
  const { l1, e1, l2, e2, p } = cn;
  const o1 = e1 === 'a' ? l1.b : l1.a, o2 = e2 === 'a' ? l2.b : l2.a;
  if (dist > d2(p, o1) - 1e-6 || dist > d2(p, o2) - 1e-6) return `A ${+dist.toFixed(2)} mm chamfer is longer than one of the lines — try a smaller distance.`;
  const T1 = add(p, mul(norm(sub(o1, p)), dist)), T2 = add(p, mul(norm(sub(o2, p)), dist));
  const ch = lineOf(createId('line'), T1, T2);
  const n1 = { ...l1, [e1]: T1 } as LineShape, n2 = { ...l2, [e2]: T2 } as LineShape;
  let shapes = replaceAt(cn.sk.shapes, l1.id, [n1]);
  shapes = replaceAt(shapes, l2.id, [n2]);
  shapes.splice(shapes.indexOf(n2) + 1, 0, ch);
  const cons = dropCornerCons(cn.sk.constraints, pr(l1.id, e1), pr(l2.id, e2));
  cons.push(C('coincident', { p1: pr(l1.id, e1), p2: pr(ch.id, 'a') }), C('coincident', { p1: pr(l2.id, e2), p2: pr(ch.id, 'b') }));
  return { shapes, constraints: cons.filter((k) => !(k.type === 'length' && 'l' in k && (k.l.id === l1.id || k.l.id === l2.id))), solids: cn.sk.solids, created: [ch.id] };
}

// ——— mirror / pattern ———

const reflect = (p: Point, a: Point, b: Point): Point => { const u = norm(sub(b, a)); const v = sub(p, a); const along = mul(u, dot(v, u)); return sub(add(a, mul(along, 2)), v); };

/** Copy rectangles as rectangles when the transform keeps them axis-aligned, otherwise as 4 lines. */
function transformShape(s: Shape, f: (p: Point) => Point, mirrored: boolean): Shape[] {
  switch (s.kind) {
    case 'line': return [{ ...s, id: createId('line'), a: f(s.a), b: f(s.b) }];
    case 'circle': { const c = f({ x: s.cx, y: s.cy }); return [{ ...s, id: createId('circle'), cx: c.x, cy: c.y }]; }
    case 'arc': {
      const c = f({ x: s.cx, y: s.cy }), st = f(arcStart(s)), en = f(arcEnd(s));
      const [p0, p1] = mirrored ? [en, st] : [st, en];
      const a0 = angOf(c, p0);
      return [normArc({ ...s, id: createId('arc'), cx: c.x, cy: c.y, a0, a1: wrapFrom(angOf(c, p1), a0 + 1e-12) })];
    }
    case 'rect': {
      const cs = rectCorners(s).map(f);
      const xs = cs.map((p) => p.x), ys = cs.map((p) => p.y);
      const aligned = cs.every((p) => xs.some((x) => Math.abs(x - p.x) < 1e-9) && (Math.abs(p.x - Math.min(...xs)) < 1e-6 || Math.abs(p.x - Math.max(...xs)) < 1e-6) && (Math.abs(p.y - Math.min(...ys)) < 1e-6 || Math.abs(p.y - Math.max(...ys)) < 1e-6));
      if (aligned) return [{ ...s, id: createId('rect'), x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }];
      return cs.map((p, i) => ({ ...lineOf(createId('line'), p, cs[(i + 1) % 4]), ...(s.construction ? { construction: true } : {}) }));
    }
  }
}

/** Mirror the selected shapes about a line; each copied point gets a Symmetric constraint to its original. */
export function mirror(sk: Sk, ids: string[], axisId: string): Op {
  const ax = sk.shapes.find((s) => s.id === axisId);
  if (!ax || ax.kind !== 'line') return 'Pick a line to mirror across (a construction line works well).';
  const sel = sk.shapes.filter((s) => ids.includes(s.id) && s.id !== axisId);
  if (!sel.length) return 'Select what to mirror first, then pick the mirror line.';
  const f = (p: Point) => reflect(p, ax.a, ax.b);
  const out: Shape[] = [];
  const cons: SketchConstraint[] = [];
  for (const s of sel) {
    const copies = transformShape(s, f, true);
    out.push(...copies);
    if (copies.length !== 1 || copies[0].kind !== s.kind) continue;
    const cp = copies[0];
    const pairs: [PtRole, PtRole][] = s.kind === 'arc' ? [['c', 'c'], ['s', 'e'], ['e', 's']] : s.kind === 'rect' ? [] : pointRoles(s).map((r) => [r, r]);
    for (const [ra, rb] of pairs) cons.push(C('symmetric', { p1: pr(s.id, ra), p2: pr(cp.id, rb), l: { id: ax.id } }));
    if (s.kind === 'circle' || s.kind === 'arc') cons.push(C('equal', { c1: { id: s.id }, c2: { id: cp.id } }));
  }
  return { shapes: [...sk.shapes, ...out], constraints: [...sk.constraints, ...cons], solids: sk.solids, created: out.map((s) => s.id) };
}

export type PatternSpec = { kind: 'rect'; nx: number; ny: number; dx: number; dy: number } | { kind: 'circular'; n: number; cx: number; cy: number; totalDeg: number };

/** Rectangular or circular pattern of the selected shapes (copies are independent). */
export function pattern(sk: Sk, ids: string[], spec: PatternSpec): Op {
  const sel = sk.shapes.filter((s) => ids.includes(s.id));
  if (!sel.length) return 'Select the shapes to pattern first.';
  const out: Shape[] = [];
  if (spec.kind === 'rect') {
    if (!(spec.nx >= 1 && spec.ny >= 1) || spec.nx * spec.ny < 2) return 'A pattern needs at least 2 copies in total (columns × rows).';
    if (spec.nx * spec.ny > 400) return 'That’s more than 400 copies — use fewer columns or rows.';
    for (let i = 0; i < spec.nx; i++) for (let j = 0; j < spec.ny; j++) {
      if (!i && !j) continue;
      for (const s of sel) out.push(...transformShape(s, (p) => ({ x: p.x + i * spec.dx, y: p.y + j * spec.dy }), false));
    }
  } else {
    if (!(spec.n >= 2) || spec.n > 360) return 'A circular pattern needs 2 to 360 copies.';
    const full = Math.abs(Math.abs(spec.totalDeg) - 360) < 1e-9;
    const step = ((spec.totalDeg * Math.PI) / 180) / (full ? spec.n : spec.n - 1);
    const c = { x: spec.cx, y: spec.cy };
    for (let i = 1; i < spec.n; i++) {
      const a = step * i, ca = Math.cos(a), sa = Math.sin(a);
      const f = (p: Point) => ({ x: c.x + (p.x - c.x) * ca - (p.y - c.y) * sa, y: c.y + (p.x - c.x) * sa + (p.y - c.y) * ca });
      for (const s of sel) out.push(...transformShape(s, f, false));
    }
  }
  return { shapes: [...sk.shapes, ...out], constraints: sk.constraints, solids: sk.solids, created: out.map((s) => s.id) };
}

/** Toggle construction on the given shapes (construction geometry is never a profile or exported). */
export function toggleConstruction(sk: Sk, ids: string[]): Op {
  const sel = sk.shapes.filter((s) => ids.includes(s.id));
  if (!sel.length) return 'Select the shapes to switch between normal and construction geometry.';
  if (sk.solids?.some((x) => ids.includes(x.sourceShapeId))) return 'That shape is extruded — delete the solid first, then make it construction geometry.';
  const on = !sel.every((s) => s.construction);
  return { shapes: sk.shapes.map((s) => { if (!ids.includes(s.id)) return s; const n = { ...s }; if (on) n.construction = true; else delete n.construction; return n; }), constraints: sk.constraints, solids: sk.solids, created: [] };
}
