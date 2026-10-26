/**
 * Snaps and inference while sketching. Priority (nearest wins inside each tier):
 *   endpoint › centre › midpoint › intersection › on-curve › horizontal/vertical alignment › grid.
 * Each snap carries what it snapped to, so committing a shape can add the matching constraint
 * (coincident, midpoint, point-on-curve). Alignment shows a dashed guide only.
 */
import type { Point, Shape } from '../types';
import type { CRef, PRef, PtRole } from './constraints';
import { arcMid, d2, getPoint, nearestOn, rectCorners, shapeHits } from './geom2';
import { pointRoles } from './constraints';

export type SnapKind = 'endpoint' | 'center' | 'midpoint' | 'intersection' | 'on-curve' | 'align' | 'grid' | 'none';
export interface Snap {
  point: Point;
  kind: SnapKind;
  /** A shape point we landed on (endpoint / centre). */
  pt?: PRef;
  /** A curve we landed on (on-curve / midpoint). */
  curve?: CRef;
  /** Alignment guides (from a reference point to the snapped point). */
  guides: { from: Point; to: Point; axis: 'h' | 'v' }[];
}

const MID_ROLES: PtRole[] = [];
void MID_ROLES;

export interface SnapOptions {
  /** Snap radius in mm (already divided by zoom). */
  tol: number;
  grid: number | null;
  exclude?: Set<string>;
  /** Extra reference points for alignment (e.g. the start of the shape being drawn). */
  refs?: Point[];
  /** Disable all object snaps (Alt held). */
  off?: boolean;
}

let hitsKey = '';
let hitsCache: { p: Point }[] = [];
function intersections(shapes: Shape[]): { p: Point }[] {
  const k = JSON.stringify(shapes);
  if (k === hitsKey) return hitsCache;
  const out: { p: Point }[] = [];
  for (let i = 0; i < shapes.length; i++) for (let j = i + 1; j < shapes.length; j++) for (const p of shapeHits(shapes[i], shapes[j])) out.push({ p });
  hitsKey = k;
  hitsCache = out;
  return out;
}

export function snapSketch(raw: Point, shapes: Shape[], o: SnapOptions): Snap {
  const grid = (): Snap => (o.grid ? { point: { x: Math.round(raw.x / o.grid) * o.grid + 0, y: Math.round(raw.y / o.grid) * o.grid + 0 }, kind: 'grid', guides: [] } : { point: raw, kind: 'none', guides: [] });
  if (o.off) return grid();
  const live = shapes.filter((s) => !o.exclude?.has(s.id));
  const best = (cands: { p: Point; snap: Omit<Snap, 'point' | 'guides'> }[]): Snap | null => {
    let b: { p: Point; snap: Omit<Snap, 'point' | 'guides'> } | null = null, bd = o.tol;
    for (const c of cands) { const dd = d2(c.p, raw); if (dd <= bd) { bd = dd; b = c; } }
    return b ? { point: { ...b.p }, ...b.snap, guides: [] } : null;
  };
  // 1. End points (line ends, arc ends, rectangle corners).
  const ends = live.flatMap((s) => pointRoles(s).filter((r) => r !== 'c').map((r) => ({ p: getPoint(s, r)!, snap: { kind: 'endpoint' as const, pt: { id: s.id, pt: r } } })));
  const e = best(ends);
  if (e) return e;
  // 2. Centres.
  const centres = live.filter((s) => s.kind === 'circle' || s.kind === 'arc').map((s) => ({ p: getPoint(s, 'c')!, snap: { kind: 'center' as const, pt: { id: s.id, pt: 'c' as PtRole } } }));
  const c = best(centres);
  if (c) return c;
  // 3. Midpoints of lines, rectangle edges and arcs.
  const mids = live.flatMap((s) => {
    if (s.kind === 'line') return [{ p: { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }, snap: { kind: 'midpoint' as const, curve: { id: s.id } } }];
    if (s.kind === 'rect') { const k = rectCorners(s); return k.map((p, i) => ({ p: { x: (p.x + k[(i + 1) % 4].x) / 2, y: (p.y + k[(i + 1) % 4].y) / 2 }, snap: { kind: 'midpoint' as const, curve: { id: s.id, edge: i } } })); }
    if (s.kind === 'arc') return [{ p: arcMid(s), snap: { kind: 'midpoint' as const, curve: { id: s.id } } }];
    return [];
  });
  const m = best(mids);
  if (m) return m;
  // 4. Intersections.
  const x = best(intersections(live).map((h) => ({ p: h.p, snap: { kind: 'intersection' as const } })));
  if (x) return x;
  // 5. On a curve.
  let on: Snap | null = null, od = o.tol * 0.6;
  for (const s of live) {
    const n = nearestOn(s, raw);
    if (n.d <= od) {
      od = n.d;
      let curve: CRef = { id: s.id };
      if (s.kind === 'rect') { const k = rectCorners(s); let bi = 0, bd = Infinity; k.forEach((p, i) => { const q = k[(i + 1) % 4]; const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; const dd = Math.abs(p.x === q.x ? raw.x - p.x : raw.y - p.y) + d2(mid, n.p) * 1e-6; if (dd < bd) { bd = dd; bi = i; } }); curve = { id: s.id, edge: bi }; }
      on = { point: n.p, kind: 'on-curve', curve, guides: [] };
    }
  }
  if (on) return on;
  // 6. Horizontal / vertical alignment with existing points.
  const refPts = [...ends.map((q) => q.p), ...centres.map((q) => q.p), ...(o.refs ?? [])];
  let ax: Point | null = null, ay: Point | null = null, dx = o.tol * 0.8, dy = o.tol * 0.8;
  for (const p of refPts) {
    if (Math.abs(p.x - raw.x) < dx && d2(p, raw) > o.tol) { dx = Math.abs(p.x - raw.x); ax = p; }
    if (Math.abs(p.y - raw.y) < dy && d2(p, raw) > o.tol) { dy = Math.abs(p.y - raw.y); ay = p; }
  }
  if (ax || ay) {
    const g = grid().point;
    const pt = { x: ax ? ax.x : g.x, y: ay ? ay.y : g.y };
    const guides: Snap['guides'] = [];
    if (ax) guides.push({ from: ax, to: pt, axis: 'v' });
    if (ay) guides.push({ from: ay, to: pt, axis: 'h' });
    return { point: pt, kind: 'align', guides };
  }
  return grid();
}
