/**
 * Timeline evaluator: runs the features in order on replicad/OpenCascade and returns named B-rep bodies.
 * Pure (no DOM, no worker): the worker, the node tests and the screenshot tool all call it with their replicad.
 */
import type * as RC from 'replicad';
import { evalNum } from '../features/expr';
import { TAP_DRILL, type Feature, type HoleF, type Timeline } from '../features/types';
import { profileDrawing } from './profile';
import type { Shape } from '../types';

import { besideOffset, unionBox, type Box3 } from '../importers/placement';
export interface KBody { id: string; name: string; shape: RC.Shape3D; feature: string }
export type FStatus = { id: string; state: 'ok' | 'error' | 'suppressed' | 'rolledback'; message?: string; ms?: number };
export interface EvalResult { bodies: KBody[]; status: FStatus[]; notes: { feature: string; text: string; thread?: { x: number; y: number; z: number; r: number; depth: number } }[] }

const bounds = (s: RC.Shape3D) => s.boundingBox.bounds as [[number, number, number], [number, number, number]];

export function evaluateTimeline(rc: typeof RC, shapes: Shape[], tl: Timeline): EvalResult {
  const bodies: KBody[] = [];
  const status: FStatus[] = [];
  const notes: EvalResult['notes'] = [];
  const P = tl.params;
  const end = tl.rollback ?? tl.features.length;
  let bodyNo = 0;
  tl.features.forEach((f, i) => {
    if (i >= end) return status.push({ id: f.id, state: 'rolledback' });
    if (f.suppressed) return status.push({ id: f.id, state: 'suppressed' });
    const t0 = Date.now();
    try {
      run(f);
      status.push({ id: f.id, state: 'ok', ms: Date.now() - t0 });
    } catch (e) {
      status.push({ id: f.id, state: 'error', message: friendly(f, e) });
    }
  });
  return { bodies, status, notes };

  function N(v: number | string | undefined, what: string): number { return evalNum(v, P, what); }
  function target(f: { target?: string }, need = true): KBody {
    const b = f.target ? bodies.find((x) => x.id === f.target) : bodies[bodies.length - 1];
    if (!b && need) throw new Error(f.target ? 'Its target body no longer exists (an earlier feature changed or was removed). Pick another body.' : 'There is no body yet — add an Extrude or Revolve first.');
    return b!;
  }
  function addBody(shape: RC.Shape3D, f: Feature, suffix = ''): void {
    bodies.push({ id: f.id + suffix, name: `Body ${++bodyNo}`, shape, feature: f.id });
  }
  function apply(op: 'new' | 'join' | 'cut' | 'intersect', tool: RC.Shape3D, f: Feature & { target?: string }): void {
    if (op === 'new') return addBody(tool, f);
    const b = target(f);
    b.shape = op === 'join' ? b.shape.fuse(tool) : op === 'cut' ? b.shape.cut(tool) : b.shape.intersect(tool);
    if (!(rc.measureVolume(b.shape) > 1e-6)) throw new Error(op === 'intersect' ? 'The intersection is empty — the new shape doesn’t overlap the body.' : 'That cut removes the whole body.');
  }
  function edgeFilter(sel: string, s: RC.Shape3D) {
    const [lo, hi] = bounds(s);
    if (sel === 'vertical') return (e: RC.EdgeFinder) => e.inDirection('Z');
    if (sel === 'top') return (e: RC.EdgeFinder) => e.inPlane('XY', hi[2]);
    if (sel === 'bottom') return (e: RC.EdgeFinder) => e.inPlane('XY', lo[2]);
    return undefined;
  }
  function holeTool(h: HoleF, x: number, y: number, top: number, through: number): RC.Shape3D {
    const tap = h.kind === 'tapped' && h.thread ? TAP_DRILL[h.thread] : null;
    if (h.kind === 'tapped' && h.thread && !tap) throw new Error(`Unknown thread “${h.thread}” — use one of ${Object.keys(TAP_DRILL).join(', ')}.`);
    const d = tap ? tap.drill : N(h.diameter, 'Diameter');
    const depth = h.depth === 'through' ? through : N(h.depth, 'Depth');
    if (!(d > 0) || !(depth > 0)) throw new Error('Hole diameter and depth must be more than 0.');
    const r = d / 2, e = 1; // e: start a little above the face so the cut is clean
    const prof: [number, number][] = [[0, top + e]];
    if (h.kind === 'counterbore') {
      const R = N(h.cbDiameter, 'Counterbore Ø') / 2, cd = N(h.cbDepth, 'Counterbore depth');
      if (!(R > r) || !(cd > 0)) throw new Error('The counterbore must be wider than the hole and deeper than 0.');
      prof.push([R, top + e], [R, top - cd], [r, top - cd]);
    } else if (h.kind === 'countersink') {
      const R = N(h.csDiameter, 'Countersink Ø') / 2, a = (N(h.csAngle ?? 90, 'Countersink angle') * Math.PI) / 360;
      if (!(R > r)) throw new Error('The countersink must be wider than the hole.');
      prof.push([R + e * Math.tan(a), top + e], [R, top], [r, top - (R - r) / Math.tan(a)]);
    } else prof.push([r, top + e]);
    prof.push([r, top - depth], [0, top - depth]);
    let pen = rc.draw(prof[0]);
    for (const p of prof.slice(1)) pen = pen.lineTo(p);
    const solid = pen.close().sketchOnPlane('XZ').revolve([0, 0, 1], { origin: [0, 0, 0] }) as RC.Shape3D;
    if (tap) notes.push({ feature: h.id, text: `${h.thread} × ${tap.pitch} tapped ${h.depth === 'through' ? 'through' : `${+depth.toFixed(2)} deep`} · tap drill Ø${tap.drill}`, thread: { x, y, z: top, r: tap.major / 2, depth } });
    return solid.translate([x, y, 0]);
  }
  function run(f: Feature): void {
    switch (f.type) {
      case 'import': {
        let solids = readSTEP(rc, f.data);
        if (f.place === 'beside') {
          const box = (list: RC.Shape3D[]) => unionBox(list.map((x) => bounds(x).flat() as Box3));
          const d = besideOffset(box(bodies.map((b) => b.shape)), box(solids));
          if (d.some((v) => Math.abs(v) > 1e-9)) solids = solids.map((x) => x.translate(d) as RC.Shape3D);
        }
        solids.forEach((sh, k) => bodies.push({ id: solids.length > 1 ? `${f.id}_${k + 1}` : f.id, name: `${f.name}${solids.length > 1 ? ` ${k + 1}` : ''}`, shape: sh, feature: f.id }));
        break;
      }
      case 'extrude': {
        const depth = N(f.depth, 'Depth');
        if (!depth) throw new Error('Depth can’t be 0.');
        const start = f.symmetric ? -depth / 2 : f.start !== undefined ? N(f.start, 'Start') : 0;
        const solid = profileDrawing(rc, shapes, f.profile).sketchOnPlane('XY', start).extrude(depth) as RC.Shape3D;
        return apply(f.op, solid, f);
      }
      case 'revolve': {
        const ax = shapes.find((s) => s.id === f.axis);
        if (!ax || ax.kind !== 'line') throw new Error('Pick a line in the sketch as the revolve axis.');
        const ang = N(f.angle, 'Angle');
        if (!(ang > 0 && ang <= 360)) throw new Error('Revolve angle must be between 0 and 360°.');
        const dir: [number, number, number] = [ax.b.x - ax.a.x, ax.b.y - ax.a.y, 0];
        const solid = profileDrawing(rc, shapes, f.profile).sketchOnPlane('XY').revolve(dir, { origin: [ax.a.x, ax.a.y, 0], angle: ang }) as RC.Shape3D;
        return apply(f.op, solid, f);
      }
      case 'fillet': case 'chamfer': {
        const b = target(f);
        const v = f.type === 'fillet' ? N(f.radius, 'Radius') : N(f.distance, 'Distance');
        if (!(v > 0)) throw new Error(`${f.type === 'fillet' ? 'Radius' : 'Distance'} must be more than 0.`);
        const filt = edgeFilter(f.edges, b.shape);
        b.shape = f.type === 'fillet' ? b.shape.fillet(v, filt) : b.shape.chamfer(v, filt);
        return;
      }
      case 'hole': {
        const b = target(f);
        if (!f.points.length) throw new Error('Pick at least one hole position.');
        const [lo, hi] = bounds(b.shape);
        for (const p of f.points) b.shape = b.shape.cut(holeTool(f, N(p.x, 'X'), N(p.y, 'Y'), hi[2], hi[2] - lo[2] + 2));
        return;
      }
      case 'mirror': {
        const b = target(f);
        const o = N(f.offset, 'Offset');
        const origin: [number, number, number] = f.plane === 'YZ' ? [o, 0, 0] : f.plane === 'XZ' ? [0, o, 0] : [0, 0, o];
        const copy = b.shape.clone().mirror(f.plane, origin) as RC.Shape3D;
        if (f.merge) b.shape = b.shape.fuse(copy); else addBody(copy, f);
        return;
      }
      case 'pattern': {
        const b = target(f);
        const copies: RC.Shape3D[] = [];
        if (f.kind === 'rect') {
          const nx = Math.round(N(f.nx ?? 1, 'Columns')), ny = Math.round(N(f.ny ?? 1, 'Rows')), dx = N(f.dx ?? 0, 'X spacing'), dy = N(f.dy ?? 0, 'Y spacing');
          if (nx < 1 || ny < 1 || nx * ny > 400) throw new Error('Pattern needs 1–400 copies in total.');
          for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (i || j) copies.push(b.shape.clone().translate([i * dx, j * dy, 0]) as RC.Shape3D);
        } else {
          const n = Math.round(N(f.count ?? 2, 'Count')), tot = N(f.totalDeg ?? 360, 'Total angle'), cx = N(f.cx ?? 0, 'Centre X'), cy = N(f.cy ?? 0, 'Centre Y');
          if (n < 2 || n > 400) throw new Error('Circular pattern needs 2–400 copies.');
          const step = Math.abs(tot) >= 360 ? 360 / n : tot / (n - 1);
          for (let k = 1; k < n; k++) copies.push(b.shape.clone().rotate(step * k, [cx, cy, 0], [0, 0, 1]) as RC.Shape3D);
        }
        if (f.merge) for (const c of copies) b.shape = b.shape.fuse(c);
        else copies.forEach((c, k) => addBody(c, f, `:${k + 1}`));
        return;
      }
      case 'combine': {
        const b = target(f);
        const tools = f.tools.map((id) => bodies.find((x) => x.id === id)).filter((x): x is KBody => !!x && x !== b);
        if (!tools.length) throw new Error('Pick one or more other bodies to combine with.');
        for (const t of tools) b.shape = f.op === 'join' ? b.shape.fuse(t.shape) : f.op === 'cut' ? b.shape.cut(t.shape) : b.shape.intersect(t.shape);
        if (!f.keepTools) for (const t of tools) bodies.splice(bodies.indexOf(t), 1);
        return;
      }
      case 'split': {
        const b = target(f);
        const r = b.shape.split(f.plane, N(f.offset, 'Offset'));
        if (!r.positive || !r.negative) throw new Error('The split plane doesn’t cross the body — change its offset.');
        b.shape = r.negative as RC.Shape3D;
        addBody(r.positive as RC.Shape3D, f, ':2');
        return;
      }
      case 'shell': {
        const b = target(f);
        const t = N(f.thickness, 'Thickness');
        if (!(t > 0)) throw new Error('Wall thickness must be more than 0.');
        const [lo, hi] = bounds(b.shape);
        if (f.openFace === 'none') throw new Error('Pick the face to open (top or bottom).');
        b.shape = b.shape.shell(t, (fc) => fc.inPlane('XY', f.openFace === 'top' ? hi[2] : lo[2]));
        return;
      }
    }
  }
}

function friendly(f: Feature, e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/^[A-Z].*[.—]/.test(m) && !/Standard_|BRep|StdFail|OCC|wasm|\d{6,}/.test(m)) return m;
  if (f.type === 'fillet' || f.type === 'chamfer') return `The kernel couldn’t ${f.type} those edges — try a smaller ${f.type === 'fillet' ? 'radius' : 'distance'} or a different edge set.`;
  if (f.type === 'shell') return 'The kernel couldn’t shell this body — try a thinner wall, or shell before filleting.';
  return `The kernel couldn’t build this ${f.type} (${m.slice(0, 80)}). Check its values and the sketch it uses.`;
}

/** Read STEP text with OpenCascade's STEPControl_Reader (lengths come back in mm) and return its solids — or, when the
 * file has none, its shells / faces as one shape — with a plain message when the file can't be read. */
export function readSTEP(rc: typeof RC, text: string): RC.Shape3D[] {
  if (!/ISO-10303-21/.test(text.slice(0, 2000))) throw new Error('This is not a STEP file (no ISO-10303-21 header).');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const oc = (rc as any).getOC();
  const name = `/import_${Math.random().toString(36).slice(2, 10)}.step`;
  oc.FS.writeFile(name, text);
  const reader = new oc.STEPControl_Reader();
  try {
    if (!reader.ReadFile(name)) throw new Error('OpenCascade could not read this STEP file (it may be damaged, or an unsupported schema).');
    reader.TransferRoots();
    const whole = reader.OneShape();
    if (whole.IsNull()) throw new Error('The STEP file has no geometry.');
    const out: RC.Shape3D[] = [];
    const exp = new oc.TopExp_Explorer(whole, oc.TopAbs_ShapeEnum.TopAbs_SOLID, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
    for (; exp.More(); exp.Next()) out.push(rc.cast(oc.TopoDS.Solid(exp.Current())) as RC.Shape3D);
    exp.delete();
    if (!out.length) out.push(rc.cast(whole) as RC.Shape3D);
    return out;
  } finally {
    reader.delete();
    try { oc.FS.unlink(name); } catch { /* already gone */ }
  }
}
