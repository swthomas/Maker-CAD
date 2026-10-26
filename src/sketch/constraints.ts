/**
 * Sketch constraints and driving dimensions. Shapes are referenced by id; points by a role on that shape:
 *   line a | b · circle c · arc c | s (start) | e (end) · rect p0..p3 (CCW from min corner, p0 = (x, y))
 * Curves: a line / circle / arc id, or a rectangle edge `{ id, edge: 0..3 }` (edge i runs p_i → p_{i+1}).
 */
import type { Shape } from '../types';

export type PtRole = 'a' | 'b' | 'c' | 's' | 'e' | 'p0' | 'p1' | 'p2' | 'p3';
export interface PRef { id: string; pt: PtRole }
export interface CRef { id: string; edge?: number }

interface Base { cid: string; /** Dimension label offset from its default spot, mm. */ off?: { x: number; y: number } }
export type SketchConstraint = Base & (
  | { type: 'coincident'; p1: PRef; p2: PRef }
  | { type: 'horizontal' | 'vertical'; l: CRef }
  | { type: 'parallel' | 'perpendicular'; l1: CRef; l2: CRef }
  | { type: 'tangent'; c1: CRef; c2: CRef }
  | { type: 'equal'; c1: CRef; c2: CRef }
  | { type: 'fix'; p: PRef; x: number; y: number }
  | { type: 'pointOn'; p: PRef; c: CRef }
  | { type: 'midpoint'; p: PRef; l: CRef }
  | { type: 'symmetric'; p1: PRef; p2: PRef; l: CRef }
  // ——— driving dimensions (value in mm or degrees) ———
  | { type: 'distance' | 'hdistance' | 'vdistance'; p1: PRef; p2: PRef; value: number }
  | { type: 'length'; l: CRef; value: number }
  | { type: 'radius' | 'diameter'; c: CRef; value: number }
  | { type: 'angle'; l1: CRef; l2: CRef; value: number }
);
export type ConstraintType = SketchConstraint['type'];
export const DIMENSION_TYPES = new Set<ConstraintType>(['distance', 'hdistance', 'vdistance', 'length', 'radius', 'diameter', 'angle']);
export const isDimension = (c: SketchConstraint): c is Extract<SketchConstraint, { value: number }> => DIMENSION_TYPES.has(c.type);

export const newCid = () => `k_${Math.random().toString(36).slice(2, 10)}`;

/** Shape ids a constraint refers to. */
export function constraintShapes(c: SketchConstraint): string[] {
  const r = c as unknown as Record<string, { id?: string } | undefined>;
  return ['p', 'p1', 'p2', 'l', 'l1', 'l2', 'c', 'c1', 'c2'].map((k) => r[k]?.id).filter((x): x is string => !!x);
}

/** Point roles available on a shape. */
export function pointRoles(s: Shape): PtRole[] {
  switch (s.kind) {
    case 'line': return ['a', 'b'];
    case 'circle': return ['c'];
    case 'arc': return ['c', 's', 'e'];
    case 'rect': return ['p0', 'p1', 'p2', 'p3'];
  }
}

const KIND_NAME: Record<Shape['kind'], string> = { line: 'line', circle: 'circle', arc: 'arc', rect: 'rectangle' };
const ROLE_NAME: Record<PtRole, string> = { a: 'start', b: 'end', c: 'centre', s: 'start', e: 'end', p0: 'corner 1', p1: 'corner 2', p2: 'corner 3', p3: 'corner 4' };

/** Short human names ("line 3", "circle 1") by drawing order of each kind. */
export function shapeNames(shapes: Shape[]): Map<string, string> {
  const n: Record<string, number> = {};
  const out = new Map<string, string>();
  for (const s of shapes) { n[s.kind] = (n[s.kind] ?? 0) + 1; out.set(s.id, `${KIND_NAME[s.kind]} ${n[s.kind]}`); }
  return out;
}

const TYPE_NAME: Record<ConstraintType, string> = {
  coincident: 'Coincident', horizontal: 'Horizontal', vertical: 'Vertical', parallel: 'Parallel', perpendicular: 'Perpendicular',
  tangent: 'Tangent', equal: 'Equal', fix: 'Fix', pointOn: 'Point on curve', midpoint: 'Midpoint', symmetric: 'Symmetric',
  distance: 'Distance', hdistance: 'Horizontal distance', vdistance: 'Vertical distance', length: 'Length', radius: 'Radius', diameter: 'Diameter', angle: 'Angle',
};
export const constraintTypeName = (t: ConstraintType) => TYPE_NAME[t];

/** Plain-language description of one constraint, e.g. "the 300 mm length of line 1" or "Horizontal on line 2". */
export function describeConstraint(c: SketchConstraint, names: Map<string, string>, fmtLen: (mm: number) => string = (v) => `${+v.toFixed(2)} mm`): string {
  const nm = (r?: { id: string; edge?: number }) => (r ? `${names.get(r.id) ?? 'a deleted shape'}${r.edge != null ? ` (edge ${r.edge + 1})` : ''}` : '?');
  const pt = (p: PRef) => `the ${ROLE_NAME[p.pt]} of ${nm(p)}`;
  switch (c.type) {
    case 'coincident': return `Coincident: ${pt(c.p1)} on ${pt(c.p2)}`;
    case 'horizontal': case 'vertical': return `${TYPE_NAME[c.type]} on ${nm(c.l)}`;
    case 'parallel': case 'perpendicular': return `${TYPE_NAME[c.type]}: ${nm(c.l1)} and ${nm(c.l2)}`;
    case 'tangent': case 'equal': return `${TYPE_NAME[c.type]}: ${nm(c.c1)} and ${nm(c.c2)}`;
    case 'fix': return `Fix on ${pt(c.p)}`;
    case 'pointOn': return `${pt(c.p)} lies on ${nm(c.c)}`;
    case 'midpoint': return `${pt(c.p)} at the midpoint of ${nm(c.l)}`;
    case 'symmetric': return `${pt(c.p1)} and ${pt(c.p2)} symmetric about ${nm(c.l)}`;
    case 'distance': case 'hdistance': case 'vdistance': return `the ${fmtLen(c.value)} ${c.type === 'distance' ? '' : c.type === 'hdistance' ? 'horizontal ' : 'vertical '}distance from ${pt(c.p1)} to ${pt(c.p2)}`.replace('  ', ' ');
    case 'length': return `the ${fmtLen(c.value)} length of ${nm(c.l)}`;
    case 'radius': return `the R${fmtLen(c.value)} radius of ${nm(c.c)}`;
    case 'diameter': return `the Ø${fmtLen(c.value)} diameter of ${nm(c.c)}`;
    case 'angle': return `the ${+c.value.toFixed(2)}° angle between ${nm(c.l1)} and ${nm(c.l2)}`;
  }
}

/** Drop constraints that point at deleted shapes. */
export function pruneConstraints(cs: SketchConstraint[], shapes: Shape[]): SketchConstraint[] {
  const ids = new Set(shapes.map((s) => s.id));
  return cs.filter((c) => constraintShapes(c).every((id) => ids.has(id)));
}
