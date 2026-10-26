/**
 * Sketch ↔ planegcs. Each shape becomes points + a primitive; each constraint becomes one planegcs constraint
 * whose id is the constraint's cid (internal ones are prefixed "int:"). Solving is synchronous once the WASM is
 * loaded; without it, shapes are returned unchanged with status 'unavailable'.
 *
 * Constrained/unconstrained colouring: after solving, each free coordinate is probed by adding a temporary
 * "keep this coordinate" constraint. If planegcs reports the probe redundant/conflicting the coordinate was already
 * determined (exact: rank test in the solver's QR diagnosis). A shape is fully constrained when all its
 * coordinates (and radius) are determined.
 */
import { duplicateId } from './uniqueIds';
import { Algorithm } from '@salusoft89/planegcs';
import type { ArcShape, Shape } from '../types';
import { describeConstraint, shapeNames, type CRef, type PRef, type PtRole, type SketchConstraint } from './constraints';
import { angOf, getPoint, normArc, refIsLine, refIsRound, rectCorners, TAU } from './geom2';
import { gcsInstance } from './solverEngine';

export interface SolveResult {
  shapes: Shape[];
  status: 'ok' | 'conflict' | 'redundant' | 'failed' | 'unavailable';
  /** User constraint ids involved in a conflict / redundancy. */
  conflicting: string[];
  redundant: string[];
  /** Degrees of freedom left (−1 if unknown). */
  dof: number;
  /** Shape ids whose every coordinate is fixed by constraints. */
  fully: Set<string>;
  /** Plain-language explanation when status ≠ ok. */
  message: string | null;
}

export interface SolveOptions {
  /** Points the user is dragging: kept where they are if the constraints allow it. */
  dragged?: PRef[];
  /** Compute per-shape fully-constrained flags (probe solves). Default true. */
  probe?: boolean;
  fmtLen?: (mm: number) => string;
}

type Prim = Record<string, unknown> & { id: string; type: string };
const P = (sid: string, role: PtRole) => `${sid}.${role}`;

/** Planegcs id of a line ref (a line, or a rectangle edge). */
function lineId(shapes: Map<string, Shape>, r: CRef): string | null {
  const s = shapes.get(r.id);
  if (!refIsLine(s, r)) return null;
  return s!.kind === 'rect' ? `${r.id}.e${r.edge}` : r.id;
}

function build(shapes: Shape[], cons: SketchConstraint[], fixed: Set<string>): { prims: Prim[]; skipped: string[] } {
  const prims: Prim[] = [];
  const pt = (id: string, x: number, y: number) => prims.push({ id, type: 'point', x, y, fixed: fixed.has(id) });
  const byId = new Map(shapes.map((s) => [s.id, s]));
  for (const s of shapes) {
    switch (s.kind) {
      case 'line':
        pt(P(s.id, 'a'), s.a.x, s.a.y); pt(P(s.id, 'b'), s.b.x, s.b.y);
        prims.push({ id: s.id, type: 'line', p1_id: P(s.id, 'a'), p2_id: P(s.id, 'b') });
        if (s.constraint) prims.push({ id: `int:${s.id}.hv`, type: s.constraint === 'h' ? 'horizontal_l' : 'vertical_l', l_id: s.id });
        if (s.lockLength) prims.push({ id: `int:${s.id}.len`, type: 'p2p_distance', p1_id: P(s.id, 'a'), p2_id: P(s.id, 'b'), distance: Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) });
        break;
      case 'circle':
        pt(P(s.id, 'c'), s.cx, s.cy);
        prims.push({ id: s.id, type: 'circle', c_id: P(s.id, 'c'), radius: s.r });
        break;
      case 'arc': {
        const st = getPoint(s, 's')!, en = getPoint(s, 'e')!;
        pt(P(s.id, 'c'), s.cx, s.cy); pt(P(s.id, 's'), st.x, st.y); pt(P(s.id, 'e'), en.x, en.y);
        prims.push({ id: s.id, type: 'arc', c_id: P(s.id, 'c'), start_id: P(s.id, 's'), end_id: P(s.id, 'e'), radius: s.r, start_angle: s.a0, end_angle: s.a1 });
        prims.push({ id: `int:${s.id}.rules`, type: 'arc_rules', a_id: s.id });
        break;
      }
      case 'rect': {
        const c = rectCorners(s);
        c.forEach((p, i) => pt(P(s.id, `p${i}` as PtRole), p.x, p.y));
        for (let i = 0; i < 4; i++) {
          prims.push({ id: `${s.id}.e${i}`, type: 'line', p1_id: P(s.id, `p${i}` as PtRole), p2_id: P(s.id, `p${(i + 1) % 4}` as PtRole) });
          prims.push({ id: `int:${s.id}.e${i}`, type: i % 2 ? 'vertical_l' : 'horizontal_l', l_id: `${s.id}.e${i}` });
        }
        break;
      }
    }
  }
  const skipped: string[] = [];
  const has = (r: PRef) => { const s = byId.get(r.id); return !!s && !!getPoint(s, r.pt); };
  const round = (r: CRef) => { const s = byId.get(r.id); return refIsRound(s) ? s! : null; };
  for (const c of cons) {
    const id = c.cid;
    let p: Prim | Prim[] | null = null;
    switch (c.type) {
      case 'coincident': if (has(c.p1) && has(c.p2)) p = { id, type: 'p2p_coincident', p1_id: P(c.p1.id, c.p1.pt), p2_id: P(c.p2.id, c.p2.pt) }; break;
      case 'horizontal': case 'vertical': { const l = lineId(byId, c.l); if (l) p = { id, type: `${c.type}_l`, l_id: l }; break; }
      case 'parallel': { const a = lineId(byId, c.l1), b = lineId(byId, c.l2); if (a && b) p = { id, type: 'parallel', l1_id: a, l2_id: b }; break; }
      case 'perpendicular': { const a = lineId(byId, c.l1), b = lineId(byId, c.l2); if (a && b) p = { id, type: 'perpendicular_ll', l1_id: a, l2_id: b }; break; }
      case 'tangent': {
        const la = lineId(byId, c.c1), lb = lineId(byId, c.c2), ra = round(c.c1), rb = round(c.c2);
        const t = (l: string, r: Shape) => (r.kind === 'circle' ? { id, type: 'tangent_lc', l_id: l, c_id: r.id } : { id, type: 'tangent_la', l_id: l, a_id: r.id });
        if (la && rb) p = t(la, rb);
        else if (lb && ra) p = t(lb, ra);
        else if (ra && rb) {
          if (ra.kind === 'circle' && rb.kind === 'circle') p = { id, type: 'tangent_cc', c1_id: ra.id, c2_id: rb.id };
          else if (ra.kind === 'arc' && rb.kind === 'arc') p = { id, type: 'tangent_aa', a1_id: ra.id, a2_id: rb.id };
          else { const [ci, ar] = ra.kind === 'circle' ? [ra, rb] : [rb, ra]; p = { id, type: 'tangent_ca', c_id: ci.id, a_id: ar.id }; }
        }
        break;
      }
      case 'equal': {
        const la = lineId(byId, c.c1), lb = lineId(byId, c.c2), ra = round(c.c1), rb = round(c.c2);
        if (la && lb) p = { id, type: 'equal_length', l1_id: la, l2_id: lb };
        else if (ra && rb) {
          if (ra.kind === 'circle' && rb.kind === 'circle') p = { id, type: 'equal_radius_cc', c1_id: ra.id, c2_id: rb.id };
          else if (ra.kind === 'arc' && rb.kind === 'arc') p = { id, type: 'equal_radius_aa', a1_id: ra.id, a2_id: rb.id };
          else { const [ci, ar] = ra.kind === 'circle' ? [ra, rb] : [rb, ra]; p = { id, type: 'equal_radius_ca', c1_id: ci.id, a2_id: ar.id }; }
        }
        break;
      }
      case 'fix': if (has(c.p)) { const q = P(c.p.id, c.p.pt); p = [{ id: `${id}`, type: 'coordinate_x', p_id: q, x: c.x }, { id: `${id}#y`, type: 'coordinate_y', p_id: q, y: c.y }]; } break;
      case 'pointOn': {
        if (!has(c.p)) break;
        const q = P(c.p.id, c.p.pt), l = lineId(byId, c.c), r = round(c.c);
        if (l) p = { id, type: 'point_on_line_pl', p_id: q, l_id: l };
        else if (r) p = r.kind === 'circle' ? { id, type: 'point_on_circle', p_id: q, c_id: r.id } : { id, type: 'point_on_arc', p_id: q, a_id: r.id };
        break;
      }
      case 'midpoint': { const l = lineId(byId, c.l); const s = byId.get(c.l.id); if (l && has(c.p) && s) { const ends = s.kind === 'rect' ? [`p${c.l.edge}`, `p${(c.l.edge! + 1) % 4}`] : ['a', 'b']; p = { id, type: 'p2p_symmetric_ppp', p1_id: P(c.l.id, ends[0] as PtRole), p2_id: P(c.l.id, ends[1] as PtRole), p_id: P(c.p.id, c.p.pt) }; } break; }
      case 'symmetric': { const l = lineId(byId, c.l); if (l && has(c.p1) && has(c.p2)) p = { id, type: 'p2p_symmetric_ppl', p1_id: P(c.p1.id, c.p1.pt), p2_id: P(c.p2.id, c.p2.pt), l_id: l }; break; }
      case 'distance': if (has(c.p1) && has(c.p2)) p = { id, type: 'p2p_distance', p1_id: P(c.p1.id, c.p1.pt), p2_id: P(c.p2.id, c.p2.pt), distance: c.value }; break;
      case 'hdistance': case 'vdistance': { if (!has(c.p1) || !has(c.p2)) break; const prop = c.type === 'hdistance' ? 'x' : 'y'; p = { id, type: 'difference', param1: { o_id: P(c.p1.id, c.p1.pt), prop }, param2: { o_id: P(c.p2.id, c.p2.pt), prop }, difference: c.value }; break; }
      case 'length': { const s = byId.get(c.l.id); if (s?.kind === 'line') p = { id, type: 'p2p_distance', p1_id: P(s.id, 'a'), p2_id: P(s.id, 'b'), distance: c.value }; else if (s?.kind === 'rect' && c.l.edge != null) p = { id, type: 'p2p_distance', p1_id: P(s.id, `p${c.l.edge}` as PtRole), p2_id: P(s.id, `p${(c.l.edge + 1) % 4}` as PtRole), distance: c.value }; break; }
      case 'radius': case 'diameter': { const r = round(c.c); if (r) p = r.kind === 'circle' ? { id, type: `circle_${c.type}`, c_id: r.id, [c.type]: c.value } : { id, type: `arc_${c.type}`, a_id: r.id, [c.type]: c.value }; break; }
      case 'angle': { const a = lineId(byId, c.l1), b = lineId(byId, c.l2); if (a && b) p = { id, type: 'l2l_angle_ll', l1_id: a, l2_id: b, angle: (c.value * Math.PI) / 180 }; break; }
    }
    if (!p) skipped.push(id);
    else prims.push(...(Array.isArray(p) ? p : [p]));
  }
  return { prims, skipped };
}

function readBack(shapes: Shape[], get: (id: string) => Record<string, number> | undefined): Shape[] {
  const xy = (id: string) => { const o = get(id); return o ? { x: o.x, y: o.y } : null; };
  return shapes.map((s) => {
    switch (s.kind) {
      case 'line': { const a = xy(P(s.id, 'a')), b = xy(P(s.id, 'b')); return a && b ? { ...s, a, b } : s; }
      case 'circle': { const c = xy(P(s.id, 'c')), o = get(s.id); return c && o ? { ...s, cx: c.x, cy: c.y, r: Math.abs(o.radius) } : s; }
      case 'arc': {
        const c = xy(P(s.id, 'c')), st = xy(P(s.id, 's')), en = xy(P(s.id, 'e'));
        if (!c || !st || !en) return s;
        const r = Math.hypot(st.x - c.x, st.y - c.y);
        const a0 = angOf(c, st);
        let a1 = angOf(c, en); while (a1 <= a0) a1 += TAU;
        return normArc({ ...s, cx: c.x, cy: c.y, r, a0, a1 } as ArcShape);
      }
      case 'rect': {
        const p0 = xy(P(s.id, 'p0')), p2 = xy(P(s.id, 'p2'));
        if (!p0 || !p2) return s;
        return { ...s, x: Math.min(p0.x, p2.x), y: Math.min(p0.y, p2.y), w: Math.abs(p2.x - p0.x), h: Math.abs(p2.y - p0.y) };
      }
    }
  });
}

const userIds = (ids: string[], cons: SketchConstraint[]) => {
  const known = new Set(cons.map((c) => c.cid));
  return [...new Set(ids.map((i) => i.replace(/#y$/, '')).filter((i) => known.has(i)))];
};

/** Solve the sketch. Never throws; on failure the input shapes come back with a plain-language message. */
/** planegcs prints FreeCAD "Sketcher…" / "Solving with…" diagnostics straight to console.log; drop just those. */
const NOISE = /^\s*(Sketcher|Solving with|GCS::)/;
function quietly<T>(fn: () => T): T {
  const log = console.log;
  console.log = (...a: unknown[]) => { if (!(typeof a[0] === 'string' && NOISE.test(a[0]))) log(...a); };
  try { return fn(); } finally { console.log = log; }
}

export function solveSketch(shapes: Shape[], cons: SketchConstraint[], opts: SolveOptions = {}): SolveResult {
  return quietly(() => solveSketchLoud(shapes, cons, opts));
}
function solveSketchLoud(shapes: Shape[], cons: SketchConstraint[], opts: SolveOptions): SolveResult {
  const g = gcsInstance();
  const fail = (status: SolveResult['status'], message: string | null, conflicting: string[] = [], redundant: string[] = []): SolveResult => ({ shapes, status, conflicting, redundant, dof: -1, fully: new Set(), message });
  if (!g) return fail('unavailable', null);
  if (!shapes.length) return { shapes, status: 'ok', conflicting: [], redundant: [], dof: 0, fully: new Set(), message: null };
  const dup = duplicateId(shapes);
  if (dup) return fail('failed', `Two shapes share the id “${dup}”, so constraints can’t be solved. Save and reopen the project to repair it.`);
  const names = shapeNames(shapes);
  const describe = (ids: string[]) => ids.map((i) => cons.find((c) => c.cid === i)).filter((c): c is SketchConstraint => !!c).map((c) => describeConstraint(c, names, opts.fmtLen));
  const run = (fixed: Set<string>, extra: Prim[] = []) => {
    g.clear_data();
    const { prims } = build(shapes, cons, fixed);
    g.push_primitives_and_params([...prims, ...extra] as never);
    const st = g.solve(Algorithm.DogLeg) as unknown as number;
    return { st, conflicting: g.get_gcs_conflicting_constraints(), redundant: g.get_gcs_redundant_constraints() };
  };
  const dragged = new Set((opts.dragged ?? []).map((r) => P(r.id, r.pt)));
  let res = run(dragged);
  if (dragged.size && (res.st === 2 || res.conflicting.length)) { dragged.clear(); res = run(dragged); }
  const conflicting = userIds(res.conflicting, cons), redundant = userIds(res.redundant, cons);
  if (res.st === 2 || conflicting.length) {
    const list = describe(conflicting);
    const msg = list.length
      ? `These constraints fight each other: ${list.join('; ')}. Delete one of them or change a dimension value.`
      : 'The sketch can’t satisfy its constraints. Undo the last change, or delete a constraint.';
    return fail('conflict', msg, conflicting, redundant);
  }
  g.apply_solution();
  const get = (id: string) => g.sketch_index.get_primitive(id) as unknown as Record<string, number> | undefined;
  const solved = readBack(shapes, get);
  const dof = (g.gcs as unknown as { dof: () => number }).dof();
  let message: string | null = null;
  let status: SolveResult['status'] = 'ok';
  if (redundant.length) {
    status = 'redundant';
    message = `Already set by other constraints: ${describe(redundant).join('; ')}. It isn’t needed — delete it to keep the sketch clean.`;
  }
  const fully = opts.probe === false ? new Set<string>() : probeFully(solved, cons, dragged);
  return { shapes: solved, status, conflicting, redundant, dof, fully, message };
}

/** Which shapes are fully constrained (see header). */
function probeFully(shapes: Shape[], cons: SketchConstraint[], fixed: Set<string>): Set<string> {
  const g = gcsInstance()!;
  const out = new Set<string>();
  const { prims } = build(shapes, cons, fixed);
  const pts = prims.filter((p) => p.type === 'point') as unknown as { id: string; x: number; y: number }[];
  if (pts.length > 240) return out; // too big to probe interactively; leave as "unknown" (drawn under-constrained)
  const test = (probe: Prim): boolean => {
    g.clear_data();
    g.push_primitives_and_params([...prims, probe] as never);
    g.solve(Algorithm.DogLeg);
    return g.get_gcs_redundant_constraints().includes(probe.id) || g.get_gcs_conflicting_constraints().includes(probe.id) || g.get_gcs_partially_redundant_constraints().includes(probe.id);
  };
  // Total DOF first: zero means everything is determined.
  g.clear_data();
  g.push_primitives_and_params(prims as never);
  g.solve(Algorithm.DogLeg);
  const dof = (g.gcs as unknown as { dof: () => number }).dof();
  if (dof === 0) { for (const s of shapes) out.add(s.id); return out; }
  const determined = new Map<string, boolean>();
  for (const p of pts) {
    determined.set(p.id, test({ id: 'probe', type: 'coordinate_x', p_id: p.id, x: p.x }) && test({ id: 'probe', type: 'coordinate_y', p_id: p.id, y: p.y }));
  }
  for (const s of shapes) {
    const ids = [...determined.keys()].filter((k) => k.startsWith(`${s.id}.`));
    let ok = ids.length > 0 && ids.every((k) => determined.get(k));
    if (ok && s.kind === 'circle') ok = test({ id: 'probe', type: 'circle_radius', c_id: s.id, radius: s.r });
    if (ok) out.add(s.id);
  }
  return out;
}
