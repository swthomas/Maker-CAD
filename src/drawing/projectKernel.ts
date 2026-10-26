/** Kernel side of drawings (runs where OpenCascade is: the worker, or Node in tests): hidden-line projections of the
 * B-rep bodies for standard and section views, as plain 2D polylines in model mm (view plane, y up). */
import type * as RC from 'replicad';
import type { EvalResult } from '../kernel/evaluate';
import type { Axis, P2, ViewKind } from './types';

export interface BodySpec { body: string; /** assembly instance pose: rotation (axis, degrees, about the origin) then translation */ pose?: { axis: [number, number, number]; angle: number; t: [number, number, number] } }
export interface ViewSpec { key: string; kind: ViewKind; section?: { axis: Axis; offset: number } }
export interface Circle2D { c: P2; r: number; full: boolean }
export interface Proj2D {
  /** Flat polylines [x0, y0, x1, y1, …]. */
  visible: number[][]; hidden: number[][];
  circles: Circle2D[];
  /** Section views: closed outlines of the cut faces (to hatch). */
  hatch: number[][];
  box: [number, number, number, number];
}
type V3 = [number, number, number];
const n3 = (v: V3): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
/** Camera per view: `dir` points from the model towards the viewer (OpenCascade HLR convention), `x` is sheet right. */
export function cameraOf(kind: ViewKind, section?: { axis: Axis }): { dir: V3; x: V3 } {
  const k = kind === 'section' ? (section?.axis === 'X' ? 'right' : section?.axis === 'Z' ? 'top' : 'front') : kind;
  if (k === 'front') return { dir: [0, -1, 0], x: [1, 0, 0] };
  if (k === 'top') return { dir: [0, 0, 1], x: [1, 0, 0] };
  if (k === 'right') return { dir: [1, 0, 0], x: [0, 1, 0] };
  return { dir: n3([1, -1, 1]), x: n3([1, 1, 0]) };
}
/** Model point → view plane (same frame as the projection). */
export function toView(kind: ViewKind, p: V3, section?: { axis: Axis }): P2 {
  const { dir, x } = cameraOf(kind, section);
  const y: V3 = [dir[1] * x[2] - dir[2] * x[1], dir[2] * x[0] - dir[0] * x[2], dir[0] * x[1] - dir[1] * x[0]];
  return [p[0] * x[0] + p[1] * x[1] + p[2] * x[2], p[0] * y[0] + p[1] * y[1] + p[2] * y[2]];
}

type Edge = { geomType: string; startPoint: { x: number; y: number }; endPoint: { x: number; y: number }; length: number; pointAt(t: number): { x: number; y: number } };
/** Projected edges (HLR output lies in the camera plane: x, y are view coordinates) → flat polylines. */
function sample(e: Edge): number[] {
  if (e.geomType === 'LINE') return [e.startPoint.x, e.startPoint.y, e.endPoint.x, e.endPoint.y];
  const n = Math.min(96, Math.max(12, Math.ceil(e.length / 1.5))), out: number[] = [];
  for (let i = 0; i <= n; i++) { const p = e.pointAt(i / n); out.push(p.x, p.y); }
  return out;
}
function circleOf(e: Edge): Circle2D | null {
  if (e.geomType !== 'CIRCLE') return null;
  const [a, b, q] = [0, 1 / 3, 2 / 3].map((t) => e.pointAt(t));
  const ax = b.x - a.x, ay = b.y - a.y, bx = q.x - a.x, by = q.y - a.y, d = 2 * (ax * by - ay * bx);
  if (Math.abs(d) < 1e-12) return null;
  const ux = (by * (ax * ax + ay * ay) - ay * (bx * bx + by * by)) / d, uy = (ax * (bx * bx + by * by) - bx * (ax * ax + ay * ay)) / d;
  const full = Math.hypot(e.startPoint.x - e.endPoint.x, e.startPoint.y - e.endPoint.y) < 1e-6;
  return { c: [a.x + ux, a.y + uy], r: Math.hypot(ux, uy), full };
}
const project = (rc: typeof RC, s: RC.AnyShape, cam: RC.ProjectionCamera, hidden: boolean) => rc.makeProjectedEdges(s, cam, hidden) as unknown as { visible: Edge[]; hidden: Edge[] };
/** Drop hidden segments lying on a visible one (coincident silhouettes): visible lines win. */
function dropCovered(hidden: number[][], visible: number[][]): number[][] {
  const segs: number[][] = [];
  for (const p of visible) for (let i = 2; i < p.length; i += 2) segs.push([p[i - 2], p[i - 1], p[i], p[i + 1]]);
  const onVisible = (x: number, y: number) => segs.some(([ax, ay, bx, by]) => { const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy; const t = l2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0; return Math.hypot(ax + t * dx - x, ay + t * dy - y) < 1e-3; });
  return hidden.filter((p) => { for (let i = 2; i < p.length; i += 2) if (!onVisible((p[i - 2] + p[i]) / 2, (p[i - 1] + p[i + 1]) / 2)) return true; return false; });
}
/** Join open polylines end to end into closed loops (cut-face outlines). */
export function chainLoops(lines: number[][], eps = 1e-4): number[][] {
  const open = lines.map((l) => l.slice()), loops: number[][] = [];
  while (open.length) {
    let cur = open.pop()!;
    for (let guard = 0; guard < 10000; guard++) {
      const ex = cur[cur.length - 2], ey = cur[cur.length - 1];
      if (Math.hypot(ex - cur[0], ey - cur[1]) < eps && cur.length > 4) break;
      const i = open.findIndex((l) => Math.hypot(l[0] - ex, l[1] - ey) < eps || Math.hypot(l[l.length - 2] - ex, l[l.length - 1] - ey) < eps);
      if (i < 0) break;
      let nx = open.splice(i, 1)[0];
      if (Math.hypot(nx[0] - ex, nx[1] - ey) >= eps) { const r: number[] = []; for (let k = nx.length - 2; k >= 0; k -= 2) r.push(nx[k], nx[k + 1]); nx = r; }
      cur = cur.concat(nx.slice(2));
    }
    loops.push(cur);
  }
  return loops;
}

export function projectViews(rc: typeof RC, res: EvalResult, bodies: BodySpec[], views: ViewSpec[]): Record<string, Proj2D> {
  const shapes: RC.AnyShape[] = [];
  for (const b of bodies) {
    const src = res.bodies.find((x) => x.id === b.body);
    if (!src) continue;
    let s = src.shape.clone() as RC.Shape3D;
    if (b.pose) { if (Math.abs(b.pose.angle) > 1e-9) s = s.rotate(b.pose.angle, [0, 0, 0], b.pose.axis); s = s.translate(b.pose.t); }
    shapes.push(s);
  }
  const out: Record<string, Proj2D> = {};
  if (!shapes.length) { for (const v of views) out[v.key] = { visible: [], hidden: [], circles: [], hatch: [], box: [0, 0, 0, 0] }; return out; }
  const all = shapes.length === 1 ? shapes[0] : rc.makeCompound(shapes as RC.Shape3D[]);
  for (const v of views) {
    const cam = cameraOf(v.kind, v.section);
    const camera = new rc.ProjectionCamera([0, 0, 0], cam.dir, cam.x);
    let target: RC.AnyShape = all, hatch: number[][] = [];
    if (v.kind === 'section' && v.section) {
      const { axis, offset } = v.section, k = axis === 'X' ? 0 : axis === 'Y' ? 1 : 2;
      const [lo, hi] = (all as RC.Shape3D).boundingBox.bounds as number[][];
      const a = lo.map((x) => x - 10), b = hi.map((x) => x + 10);
      // remove the viewer's side of the plane: X / Z keep ≤ offset (seen from +X / +Z), Y keeps ≥ offset (seen from −Y)
      if (axis === 'Y') b[k] = offset; else a[k] = offset;
      const kept = shapes.map((s) => (s as RC.Shape3D).cut(rc.makeBox(a as V3, b as V3))).filter((s) => s.faces.length);
      target = kept.length === 1 ? kept[0] : rc.makeCompound(kept);
      const capFaces = kept.flatMap((s) => s.faces.filter((f) => f.geomType === 'PLANE' && Math.abs(f.center[(['x', 'y', 'z'] as const)[k]] - offset) < 1e-6 && Math.abs(Math.abs(f.normalAt()[(['x', 'y', 'z'] as const)[k]]) - 1) < 1e-6));
      if (capFaces.length) {
        const lines: number[][] = [];
        for (const f of capFaces) for (const e of project(rc, f, camera, false).visible) lines.push(sample(e));
        hatch = chainLoops(lines);
      }
    }
    const withHidden = v.kind !== 'iso' && v.kind !== 'section';
    const p = project(rc, target, camera, withHidden);
    const vis = p.visible, hid = withHidden ? p.hidden : [];
    const visible = vis.map(sample), hidden = dropCovered(hid.map(sample), visible);
    const circles = vis.map(circleOf).filter((c): c is Circle2D => !!c);
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const l of visible) for (let i = 0; i < l.length; i += 2) { box[0] = Math.min(box[0], l[i]); box[1] = Math.min(box[1], l[i + 1]); box[2] = Math.max(box[2], l[i]); box[3] = Math.max(box[3], l[i + 1]); }
    if (!visible.length) box.splice(0, 4, 0, 0, 0, 0);
    out[v.key] = { visible, hidden, circles, hatch, box };
  }
  return out;
}
