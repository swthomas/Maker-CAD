/**
 * True-arc DXF (R12) for extrusions whose source carries exact profile geometry (tcf.design profiles[*].exact):
 * closed POLYLINEs with per-vertex bulges (code 42) plus CIRCLE holes. Written beside the standard polyline DXF as
 * `<stem>.exact.dxf`; the standard file and its checks are unchanged.
 */
import type { Pt } from '../csg';
import type { ExactProfile } from '../importFormat/model';
import { exactLoopBulges, tessellateExact } from '../importFormat/model';
import { CUT_LAYER } from './dxf';

export interface ExactFlat { loops: { pts: Pt[]; bulge: number[] }[]; circles: { cx: number; cy: number; r: number }[] }

/** Exact profile → loops in the part's canonical frame (`frame` = the rigid map the standard DXF used). */
export function exactFlat(ex: ExactProfile, frame: (p: Pt) => Pt): ExactFlat {
  const loops = [ex.outer, ...(ex.holes ?? []).filter((h) => 'segs' in h)].map((l) => {
    const b = exactLoopBulges(l as Parameters<typeof exactLoopBulges>[0]);
    return { pts: b.pts.map(([x, y]) => frame({ x, y })), bulge: b.bulge };
  });
  const circles = (ex.holes ?? []).flatMap((h) => ('circle' in h ? [(() => { const c = frame({ x: h.circle.cx, y: h.circle.cy }); return { cx: c.x, cy: c.y, r: h.circle.diameter / 2 }; })()] : []));
  return { loops, circles };
}

/** Polygon area of an exact profile, arcs included (for checking against the tessellated outline). */
export function exactArea(ex: ExactProfile, seg = 64): number {
  const area = (pts: [number, number][]) => Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  let a = area(tessellateExact(ex.outer, seg));
  for (const h of ex.holes ?? []) a -= 'circle' in h ? Math.PI * (h.circle.diameter / 2) ** 2 : area(tessellateExact(h, seg));
  return a;
}

const n = (v: number) => { const r = Number(v.toFixed(6)); return String(Object.is(r, -0) ? 0 : r); };
export function exactProfileDXF(f: ExactFlat): string {
  const out: string[] = [];
  const g = (code: number, value: string | number) => out.push(String(code), typeof value === 'number' ? n(value) : value);
  const all = [...f.loops.flatMap((l) => l.pts), ...f.circles.flatMap((c) => [{ x: c.cx - c.r, y: c.cy - c.r }, { x: c.cx + c.r, y: c.cy + c.r }])];
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$INSUNITS'); g(70, '4');
  g(9, '$MEASUREMENT'); g(70, '1');
  g(9, '$EXTMIN'); g(10, Math.min(...all.map((p) => p.x))); g(20, Math.min(...all.map((p) => p.y))); g(30, 0);
  g(9, '$EXTMAX'); g(10, Math.max(...all.map((p) => p.x))); g(20, Math.max(...all.map((p) => p.y))); g(30, 0);
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, '1');
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, '0'); g(3, 'Solid line'); g(72, '65'); g(73, '0'); g(40, 0);
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, '1');
  g(0, 'LAYER'); g(2, CUT_LAYER); g(70, '0'); g(62, '7'); g(6, 'CONTINUOUS');
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  for (const l of f.loops) {
    g(0, 'POLYLINE'); g(8, CUT_LAYER); g(66, '1'); g(10, 0); g(20, 0); g(30, 0); g(70, '1');
    l.pts.forEach((p, i) => { g(0, 'VERTEX'); g(8, CUT_LAYER); g(10, p.x); g(20, p.y); g(30, 0); if (l.bulge[i]) g(42, l.bulge[i]); });
    g(0, 'SEQEND'); g(8, CUT_LAYER);
  }
  for (const c of f.circles) { g(0, 'CIRCLE'); g(8, CUT_LAYER); g(10, c.cx); g(20, c.cy); g(30, 0); g(40, c.r); }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return out.join('\n') + '\n';
}
