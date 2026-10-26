/** Closed profiles made of chained lines and arcs (construction geometry ignored). */
import type { Point, Shape } from '../types';
import { openEnds, tessellate } from './geom2';

export interface LoopProfile {
  /** Member shape ids, in walking order. */
  members: string[];
  /** Closed polygon (arcs tessellated), counter-clockwise, no repeated last point. */
  pts: Point[];
}

const TOL = 1e-3;
const key = (p: Point) => `${Math.round(p.x / TOL)}:${Math.round(p.y / TOL)}`;

/** Every simple closed chain of non-construction lines/arcs (each joint shared by exactly two curve ends). */
export function findLoops(shapes: Shape[]): LoopProfile[] {
  const curves = shapes.filter((s) => (s.kind === 'line' || s.kind === 'arc') && !s.construction);
  // Snap nearly-equal end points into one node (grid key + neighbours).
  const nodes: Point[] = [];
  const nodeOf = (p: Point): number => {
    for (let i = 0; i < nodes.length; i++) if (Math.abs(nodes[i].x - p.x) <= TOL && Math.abs(nodes[i].y - p.y) <= TOL) return i;
    nodes.push(p);
    return nodes.length - 1;
  };
  const ends = new Map<string, [number, number]>();
  const at = new Map<number, string[]>();
  for (const c of curves) {
    const [e0, e1] = openEnds(c);
    const n0 = nodeOf(e0.p), n1 = nodeOf(e1.p);
    if (n0 === n1) continue;
    ends.set(c.id, [n0, n1]);
    for (const n of [n0, n1]) at.set(n, [...(at.get(n) ?? []), c.id]);
  }
  const seen = new Set<string>();
  const loops: LoopProfile[] = [];
  const byId = new Map(curves.map((c) => [c.id, c]));
  for (const start of ends.keys()) {
    if (seen.has(start)) continue;
    // Walk from `start` until we return to its first node; bail at any branch (degree ≠ 2).
    const members: string[] = [];
    const pts: Point[] = [];
    let cur = start;
    let [from, to] = ends.get(start)!;
    const first = from;
    let ok = true;
    for (let guard = 0; guard < 10000; guard++) {
      members.push(cur);
      const s = byId.get(cur)!;
      let poly = tessellate(s, 3);
      if (nodeOf(poly[0]) !== from) poly = [...poly].reverse();
      pts.push(...poly.slice(0, -1));
      if (to === first) break;
      const nxt = (at.get(to) ?? []).filter((id) => id !== cur);
      if ((at.get(to) ?? []).length !== 2 || nxt.length !== 1) { ok = false; break; }
      cur = nxt[0];
      const [a, b] = ends.get(cur)!;
      [from, to] = a === to ? [a, b] : [b, a];
      if (members.includes(cur)) { ok = false; break; }
    }
    for (const m of members) seen.add(m);
    if (!ok || members.length < 2 || (at.get(first) ?? []).length !== 2) continue;
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a.x * b.y - b.x * a.y; }
    if (Math.abs(area) < 1e-6) continue;
    loops.push({ members, pts: area < 0 ? [...pts].reverse() : pts });
  }
  void key;
  return loops;
}

/** The closed loop containing shape `id`, if any. */
export function loopContaining(shapes: Shape[], id: string): LoopProfile | null {
  return findLoops(shapes).find((l) => l.members.includes(id)) ?? null;
}

/** Where a chain is open: dangling end points (for the "not closed" message). */
export function openPoints(shapes: Shape[], id: string): Point[] {
  const curves = shapes.filter((s) => (s.kind === 'line' || s.kind === 'arc') && !s.construction);
  const all = curves.flatMap((c) => openEnds(c).map((e) => e.p));
  const near = (a: Point, b: Point) => Math.abs(a.x - b.x) <= TOL && Math.abs(a.y - b.y) <= TOL;
  // Connected component of `id`.
  const comp = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of curves) {
      if (comp.has(c.id)) continue;
      const ce = openEnds(c).map((e) => e.p);
      if ([...comp].some((m) => { const s = curves.find((x) => x.id === m); return s && openEnds(s).some((e) => ce.some((p) => near(p, e.p))); })) { comp.add(c.id); grew = true; }
    }
  }
  return curves.filter((c) => comp.has(c.id)).flatMap((c) => openEnds(c).map((e) => e.p)).filter((p) => all.filter((q) => near(p, q)).length === 1);
}
