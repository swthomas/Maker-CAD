/** DXF import into the sketch (Phase 7): LINE, ARC, CIRCLE, LWPOLYLINE and POLYLINE (straight and bulged segments).
 * Units from $INSUNITS (inches / feet / cm / m → mm; unitless assumed mm). Other entities are counted and reported. */
import { readDXF } from '../fab/dxf';
import type { Shape, Point } from '../types';

export interface DxfImport { shapes: Shape[]; counts: Record<string, number>; skipped: Record<string, number>; scale: number; units: string }
const UNITS: Record<string, [number, string]> = { '0': [1, 'unitless (as mm)'], '1': [25.4, 'inches'], '2': [304.8, 'feet'], '4': [1, 'mm'], '5': [10, 'cm'], '6': [1000, 'm'] };

export function dxfToSketch(text: string, opts: { idPrefix?: string; scale?: number } = {}): DxfImport {
  if (!/\bENTITIES\b/.test(text) || !/^\s*0\s*$/m.test(text)) throw new Error('This is not an ASCII DXF (no ENTITIES section). Binary DXF and DWG are not supported — save as ASCII DXF.');
  const { header, entities } = readDXF(text);
  const [k, units] = opts.scale ? [opts.scale, 'as chosen'] : UNITS[header.$INSUNITS ?? '0'] ?? [1, `unit code ${header.$INSUNITS} (as mm)`];
  const pre = opts.idPrefix ?? `dxf${Math.random().toString(36).slice(2, 6)}_`;
  let n = 0;
  const id = () => `${pre}${++n}`;
  const shapes: Shape[] = [], counts: Record<string, number> = {}, skipped: Record<string, number> = {};
  const P = (x: number, y: number): Point => ({ x: x * k, y: y * k });
  const seg = (a: Point, b: Point, bulge: number) => {
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) return;
    if (Math.abs(bulge) < 1e-9) { shapes.push({ id: id(), kind: 'line', a, b }); return; }
    // bulge = tan(θ/4), positive = counter-clockwise from a to b
    const th = 4 * Math.atan(bulge), c = Math.hypot(b.x - a.x, b.y - a.y), r = c / (2 * Math.sin(Math.abs(th) / 2));
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, d = Math.sqrt(Math.max(0, r * r - (c / 2) ** 2)), ux = (b.x - a.x) / c, uy = (b.y - a.y) / c;
    const s = (Math.abs(th) > Math.PI ? -1 : 1) * Math.sign(th);
    const cx = mx - uy * d * s, cy = my + ux * d * s;
    let a0 = Math.atan2(a.y - cy, a.x - cx), a1 = Math.atan2(b.y - cy, b.x - cx);
    if (th < 0) [a0, a1] = [a1, a0];
    while (a1 <= a0) a1 += 2 * Math.PI;
    shapes.push({ id: id(), kind: 'arc', cx, cy, r, a0, a1 });
  };
  for (const e of entities) {
    const g = (c: number, d = 0) => { const v = e.codes.find((x) => x[0] === c)?.[1]; return v === undefined ? d : Number(v); };
    const before = shapes.length;
    if (e.type === 'LINE') seg(P(g(10), g(20)), P(g(11), g(21)), 0);
    else if (e.type === 'CIRCLE') { if (g(40) > 0) shapes.push({ id: id(), kind: 'circle', cx: g(10) * k, cy: g(20) * k, r: g(40) * k }); }
    else if (e.type === 'ARC') {
      const a0 = (g(50) * Math.PI) / 180; let a1 = (g(51) * Math.PI) / 180;
      while (a1 <= a0) a1 += 2 * Math.PI;
      if (g(40) > 0) shapes.push({ id: id(), kind: 'arc', cx: g(10) * k, cy: g(20) * k, r: g(40) * k, a0, a1 });
    } else if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') {
      const pts: { p: Point; b: number }[] = [];
      if (e.type === 'LWPOLYLINE') {
        for (const [c, v] of e.codes) {
          if (c === 10) pts.push({ p: { x: Number(v) * k, y: 0 }, b: 0 });
          else if (c === 20 && pts.length) pts[pts.length - 1].p.y = Number(v) * k;
          else if (c === 42 && pts.length) pts[pts.length - 1].b = Number(v);
        }
      } else for (const vc of e.vertices) { const f = (c: number) => Number(vc.find((x) => x[0] === c)?.[1] ?? 0); pts.push({ p: P(f(10), f(20)), b: f(42) }); }
      const closed = (g(70) & 1) === 1;
      for (let i = 0; i + 1 < pts.length; i++) seg(pts[i].p, pts[i + 1].p, pts[i].b);
      if (closed && pts.length > 2) seg(pts[pts.length - 1].p, pts[0].p, pts[pts.length - 1].b);
    } else { skipped[e.type] = (skipped[e.type] ?? 0) + 1; continue; }
    if (shapes.length > before) counts[e.type] = (counts[e.type] ?? 0) + 1;
  }
  if (!shapes.length) throw new Error(`No lines, arcs, circles or polylines found${Object.keys(skipped).length ? ` (skipped ${Object.entries(skipped).map(([t, c]) => `${c} ${t}`).join(', ')})` : ''}.`);
  return { shapes, counts, skipped, scale: k, units };
}
