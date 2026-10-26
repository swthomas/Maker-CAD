/**
 * Sketch solids → real bodies: through-holes from inner loops and Cut (subtract) operations, via manifold-3d.
 *
 * Rules
 *  - A 'new' solid's profile is its rect/circle. Every closed rect/circle that lies strictly inside that profile and is
 *    not itself extruded (and not inside another such loop — islands are ignored — nor inside an inner body's
 *    profile, where it belongs to that body instead) becomes a through-hole.
 *  - A 'cut' solid removes its profile prism from every body it overlaps, from that body's top face down by the cut's
 *    depth (depth ≥ body thickness = through cut).
 * Coordinates: sketch mm, +Y up, extrusion along +Z from the sketch plane (z = 0).
 */
import { csg, csgReady, ccw, circlePts, extrudeRegions, meshOf, regionsOf, scoped, signedArea, toVec2, type IndexedMesh, type Pt, type Region } from './csg';
import { CYL_SEGMENTS_SOLID, SKETCH_ORIGIN_3D } from './exportMesh';
import { rectBounds } from './geometry';
import type { CircleShape, DocumentState, RectShape, Shape, Solid } from './types';
import { findLoops } from './sketch/profiles';

export type Loop = { kind: 'circle'; cx: number; cy: number; r: number } | { kind: 'poly'; pts: Pt[] };

export interface Body {
  id: string;
  solid: Solid;
  /** Body mesh in sketch coordinates (z = extrusion). */
  mesh: IndexedMesh;
  depth: number;
  holeShapeIds: string[];
  cutIds: string[];
  /** Cuts that did not go all the way through (pockets/steps) — the part is then not a flat profile. */
  blindCutIds: string[];
  /** Flat profile when the body is a constant-thickness plate (no blind cuts). Circles stay true circles. */
  profile: { outer: Loop; holes: Loop[] }[] | null;
}

/** A closed chain of sketch lines/arcs, addressed by any of its member shape ids. */
export interface LoopShape { kind: 'loop'; id: string; members: string[]; pts: Pt[] }
type Closed = RectShape | CircleShape | LoopShape;
const isClosed = (s: Shape): s is RectShape | CircleShape => (s.kind === 'rect' || s.kind === 'circle') && !s.construction;
const EPS = 1e-6;

/** Every closed profile in the sketch: rectangles, circles and closed line/arc chains. */
export function closedProfiles(shapes: Shape[]): Closed[] {
  const loops: LoopShape[] = findLoops(shapes).map((l) => ({ kind: 'loop', id: l.members[0], members: l.members, pts: l.pts }));
  return [...shapes.filter(isClosed), ...loops];
}
/** The closed profile a solid points at (a rect/circle id, or any member of a closed chain). */
export function closedFor(shapes: Shape[], id: string, all = closedProfiles(shapes)): Closed | null {
  return all.find((c) => (c.kind === 'loop' ? c.members.includes(id) : c.id === id)) ?? null;
}
const memberIds = (c: Closed) => (c.kind === 'loop' ? c.members : [c.id]);

export function shapeLoop(s: Closed): Loop {
  if (s.kind === 'loop') return { kind: 'poly', pts: s.pts };
  if (s.kind === 'circle') return { kind: 'circle', cx: s.cx, cy: s.cy, r: Math.abs(s.r) };
  const b = rectBounds(s);
  return { kind: 'poly', pts: [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }] };
}
export function loopPts(l: Loop, segments = CYL_SEGMENTS_SOLID): Pt[] {
  return l.kind === 'circle' ? circlePts(l.cx, l.cy, l.r, segments) : ccw(l.pts);
}

function inside(inner: Closed, outer: Closed): boolean {
  if (inner.kind === 'loop' || outer.kind === 'loop') {
    const pts = loopPts(shapeLoop(inner), 48);
    if (outer.kind === 'circle') return pts.every((p) => Math.hypot(p.x - outer.cx, p.y - outer.cy) < outer.r - EPS);
    const poly = (shapeLoop(outer) as { pts: Pt[] }).pts;
    return pts.every((p) => pointInPoly(p, poly)) && !memberIds(inner).some((m) => memberIds(outer).includes(m));
  }
  if (outer.kind === 'rect') {
    const o = rectBounds(outer);
    const [x0, y0, x1, y1] = inner.kind === 'rect'
      ? (() => { const b = rectBounds(inner); return [b.x, b.y, b.x + b.w, b.y + b.h]; })()
      : [inner.cx - inner.r, inner.cy - inner.r, inner.cx + inner.r, inner.cy + inner.r];
    return x0 > o.x + EPS && y0 > o.y + EPS && x1 < o.x + o.w - EPS && y1 < o.y + o.h - EPS;
  }
  if (inner.kind === 'circle') return Math.hypot(inner.cx - outer.cx, inner.cy - outer.cy) + inner.r < outer.r - EPS;
  return (shapeLoop(inner) as { pts: Pt[] }).pts.every((p) => Math.hypot(p.x - outer.cx, p.y - outer.cy) < outer.r - EPS);
}

const bbox = (l: Loop) => (l.kind === 'circle' ? { x0: l.cx - l.r, y0: l.cy - l.r, x1: l.cx + l.r, y1: l.cy + l.r } : {
  x0: Math.min(...l.pts.map((p) => p.x)), y0: Math.min(...l.pts.map((p) => p.y)), x1: Math.max(...l.pts.map((p) => p.x)), y1: Math.max(...l.pts.map((p) => p.y)),
});
const overlaps = (a: Loop, b: Loop) => { const A = bbox(a), B = bbox(b); return A.x0 < B.x1 && B.x0 < A.x1 && A.y0 < B.y1 && B.y0 < A.y1; };

/** Holes of a 'new' solid (shape ids), per the rules above. */
export function holesFor(state: DocumentState, sol: Solid, all = closedProfiles(state.shapes)): Closed[] {
  const outer = closedFor(state.shapes, sol.sourceShapeId, all);
  if (!outer) return [];
  const used = new Set(state.solids.map((s) => s.sourceShapeId));
  const cands = all.filter((s) => s !== outer && !memberIds(s).some((m) => used.has(m)) && inside(s, outer));
  // A loop belongs to the innermost body profile around it (e.g. a bore in a dowel standing on a plate).
  const innerBodies = state.solids
    .filter((s) => s.op !== 'cut' && s.id !== sol.id)
    .map((s) => closedFor(state.shapes, s.sourceShapeId, all))
    .filter((sh): sh is Closed => !!sh && inside(sh, outer));
  return cands.filter((h) => !cands.some((o) => o !== h && inside(h, o)) && !innerBodies.some((b) => inside(h, b)));
}

/** Evaluate every 'new' solid into a body. Requires the CSG engine (see csgReady()). */
export function evaluateBodies(state: DocumentState): Body[] {
  if (!csgReady()) return [];
  const M = csg();
  const bodies: Body[] = [];
  const cutSolids = state.solids.filter((s) => s.op === 'cut');
  const all = closedProfiles(state.shapes);
  for (const sol of state.solids) {
    if (sol.op === 'cut') continue;
    const shape = closedFor(state.shapes, sol.sourceShapeId, all);
    if (!shape) continue;
    const outerLoop = shapeLoop(shape);
    const holes = holesFor(state, sol, all);
    const holeLoops = holes.map(shapeLoop);
    const cuts = cutSolids
      .map((c) => ({ c, shape: closedFor(state.shapes, c.sourceShapeId, all) }))
      .filter((x): x is { c: Solid; shape: Closed } => !!x.shape && overlaps(shapeLoop(x.shape), outerLoop));
    const body = scoped((keep) => {
      const outerCS = keep(new M.CrossSection([toVec2(loopPts(outerLoop))], 'Positive'));
      let cs = outerCS;
      if (holeLoops.length) cs = keep(cs.subtract(keep(new M.CrossSection(holeLoops.map((h) => toVec2(loopPts(h))), 'Positive'))));
      let man = keep(M.Manifold.extrude(cs, sol.depth));
      const applied: string[] = [], blind: string[] = [];
      const through: Loop[] = [];
      for (const { c, shape: cshape } of cuts) {
        const loop = shapeLoop(cshape);
        const isThrough = c.depth >= sol.depth - 1e-9;
        const z0 = isThrough ? -1 : sol.depth - c.depth;
        const prismH = sol.depth + 1 - z0;
        const prism = keep(keep(M.Manifold.extrude(keep(new M.CrossSection([toVec2(loopPts(loop))], 'Positive')), prismH)).translate([0, 0, z0]));
        const next = keep(man.subtract(prism));
        if (Math.abs(next.volume() - man.volume()) < 1e-6) continue; // footprint bbox overlapped but no material removed
        man = next;
        applied.push(c.id);
        if (isThrough) through.push(loop);
        else blind.push(c.id);
      }
      const mesh = meshOf(man);
      let profile: Body['profile'] = null;
      if (!blind.length) profile = flatProfile(outerLoop, holeLoops, through);
      return { mesh, applied, blind, profile };
    });
    if (!body.mesh.indices.length) continue;
    bodies.push({ id: sol.id, solid: sol, mesh: body.mesh, depth: sol.depth, holeShapeIds: holes.flatMap(memberIds), cutIds: body.applied, blindCutIds: body.blind, profile: body.profile });
  }
  return bodies;
}

/**
 * 2D plate profile(s): outer − holes − through cuts. Circular holes that touch nothing else and the untouched
 * circular outer stay true circles (DXF CIRCLE); everything else is resolved to polylines by the 2D boolean.
 */
export function flatProfile(outer: Loop, holes: Loop[], throughCuts: Loop[]): { outer: Loop; holes: Loop[] }[] {
  const M = csg();
  const all = [...holes, ...throughCuts];
  const isolated = (l: Loop, i: number) => l.kind === 'circle' && !all.some((o, j) => j !== i && overlaps(l, o)) && (outer.kind === 'circle' ? Math.hypot(l.cx - outer.cx, l.cy - outer.cy) + l.r < outer.r - EPS : (() => { const b = bbox(outer); return l.cx - l.r > b.x0 && l.cx + l.r < b.x1 && l.cy - l.r > b.y0 && l.cy + l.r < b.y1; })());
  const keepCircles = all.filter((l, i) => isolated(l, i));
  const rest = all.filter((l, i) => !isolated(l, i));
  if (!rest.length) return [{ outer, holes: keepCircles }];
  return scoped((keep) => {
    const cs = keep(keep(new M.CrossSection([toVec2(loopPts(outer))], 'Positive')).subtract(keep(new M.CrossSection(rest.map((l) => toVec2(loopPts(l))), 'Positive'))));
    const regions = regionsOf(cs);
    return regions.map((r) => {
      const circ = keepCircles.filter((c) => c.kind === 'circle' && pointInPoly({ x: c.cx, y: c.cy }, r.outer) && !r.holes.some((h) => pointInPoly({ x: (c as { cx: number }).cx, y: (c as { cy: number }).cy }, h)));
      return { outer: { kind: 'poly', pts: r.outer } as Loop, holes: [...r.holes.map((h) => ({ kind: 'poly', pts: h }) as Loop), ...circ] };
    });
  });
}

export function pointInPoly(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** Sketch coords (x, y, z-extrude) → three.js world (Y up), matching solidPosition() in exportMesh.ts. */
export const sketchToWorld = (x: number, y: number, z: number): [number, number, number] => [SKETCH_ORIGIN_3D.x + x, z, SKETCH_ORIGIN_3D.z - y];

/** Region list for an extruded profile (used by fab export to rebuild per-part meshes). */
export function profileRegions(p: { outer: Loop; holes: Loop[] }, segments = CYL_SEGMENTS_SOLID): Region {
  return { outer: loopPts(p.outer, segments), holes: p.holes.map((h) => { const pts = loopPts(h, segments); return signedArea(pts) > 0 ? [...pts].reverse() : pts; }) };
}
export function extrudeProfile(p: { outer: Loop; holes: Loop[] }[], t: number, segments = CYL_SEGMENTS_SOLID): IndexedMesh {
  return extrudeRegions(p.map((x) => profileRegions(x, segments)), t);
}
