/**
 * Sketch → ASCII DXF (mm, Y up).
 *  - 'r12' (default): true AutoCAD R12 (AC1009): LINE, CIRCLE, and closed POLYLINE/VERTEX/SEQEND for rectangles.
 *  - 'lw': same, but rectangles as LWPOLYLINE. LWPOLYLINE only exists from R14/R2000, so this variant
 *    is labelled AC1015 (minimal: HEADER + ENTITIES). Most laser/CNC tools read either.
 */
import { rectBounds } from './geometry';
import type { Shape } from './types';
import { tessellate } from './sketch/geom2';

export type DxfFlavor = 'r12' | 'lw';

const n = (v: number) => {
  const r = Number(v.toFixed(6));
  return String(Object.is(r, -0) ? 0 : r);
};

export function sketchToDXF(all: Shape[], flavor: DxfFlavor = 'r12'): string {
  const shapes = all.filter((s) => !s.construction); // construction geometry is reference only
  const deg = (r: number) => (r * 180) / Math.PI;
  const out: string[] = [];
  const g = (code: number, value: string | number) => out.push(String(code), typeof value === 'number' ? n(value) : value);

  // Extents.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const ext = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const s of shapes) {
    if (s.kind === 'line') { ext(s.a.x, s.a.y); ext(s.b.x, s.b.y); }
    else if (s.kind === 'rect') { const b = rectBounds(s); ext(b.x, b.y); ext(b.x + b.w, b.y + b.h); }
    else if (s.kind === 'arc') { for (const p of tessellate(s, 2)) ext(p.x, p.y); }
    else { ext(s.cx - s.r, s.cy - s.r); ext(s.cx + s.r, s.cy + s.r); }
  }
  if (!shapes.length) { x0 = y0 = x1 = y1 = 0; }

  g(999, 'Maker CAD sketch export - units mm');
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, flavor === 'lw' ? 'AC1015' : 'AC1009');
  g(9, '$INSUNITS'); g(70, '4'); // 4 = millimetres
  g(9, '$EXTMIN'); g(10, x0); g(20, y0); g(30, 0);
  g(9, '$EXTMAX'); g(10, x1); g(20, y1); g(30, 0);
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  for (const s of shapes) {
    if (s.kind === 'line') {
      g(0, 'LINE'); g(8, '0');
      g(10, s.a.x); g(20, s.a.y); g(30, 0);
      g(11, s.b.x); g(21, s.b.y); g(31, 0);
    } else if (s.kind === 'circle') {
      g(0, 'CIRCLE'); g(8, '0');
      g(10, s.cx); g(20, s.cy); g(30, 0); g(40, s.r);
    } else if (s.kind === 'arc') {
      // DXF ARC: centre, radius, start/end angle in degrees, counter-clockwise.
      g(0, 'ARC'); g(8, '0');
      g(10, s.cx); g(20, s.cy); g(30, 0); g(40, s.r);
      g(50, ((deg(s.a0) % 360) + 360) % 360); g(51, ((deg(s.a1) % 360) + 360) % 360);
    } else {
      const b = rectBounds(s);
      const pts = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
      if (flavor === 'lw') {
        g(0, 'LWPOLYLINE'); g(8, '0'); g(90, '4'); g(70, '1');
        for (const [x, y] of pts) { g(10, x); g(20, y); }
      } else {
        g(0, 'POLYLINE'); g(8, '0'); g(66, '1'); g(10, 0); g(20, 0); g(30, 0); g(70, '1');
        for (const [x, y] of pts) { g(0, 'VERTEX'); g(8, '0'); g(10, x); g(20, y); g(30, 0); }
        g(0, 'SEQEND'); g(8, '0');
      }
    }
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return out.join('\n') + '\n';
}
