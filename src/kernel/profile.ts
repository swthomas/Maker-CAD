/** Sketch profiles → replicad drawings (exact lines and arcs; inner closed profiles become holes). */
import type * as RC from 'replicad';
import { closedFor, closedProfiles, loopPts, shapeLoop } from '../bodies';
import { rectBounds } from '../geometry';
import { arcEnd, arcMid, arcStart, d2 } from '../sketch/geom2';
import type { Point, Shape } from '../types';

type Closed = NonNullable<ReturnType<typeof closedFor>>;
const TOL = 1e-3;

function outline(rc: typeof RC, shapes: Shape[], c: Closed): RC.Drawing {
  if (c.kind === 'circle') return rc.drawCircle(Math.abs(c.r)).translate(c.cx, c.cy);
  if (c.kind === 'rect') { const b = rectBounds(c); return rc.drawRectangle(b.w, b.h).translate(b.x + b.w / 2, b.y + b.h / 2); }
  // Walk the loop members in order, each from the end touching the previous one.
  const byId = new Map(shapes.map((s) => [s.id, s]));
  const segs = c.members.map((id) => byId.get(id)!);
  const ends = (s: Shape): [Point, Point] => (s.kind === 'line' ? [s.a, s.b] : s.kind === 'arc' ? [arcStart(s), arcEnd(s)] : [{ x: 0, y: 0 }, { x: 0, y: 0 }]);
  const [a0, b0] = ends(segs[0]);
  const [a1, b1] = ends(segs[1] ?? segs[0]);
  let cur = Math.min(d2(b0, a1), d2(b0, b1)) <= Math.min(d2(a0, a1), d2(a0, b1)) ? a0 : b0;
  const start = cur;
  let pen = rc.draw([start.x, start.y]);
  segs.forEach((s, i) => {
    const [p, q] = ends(s);
    const fwd = d2(p, cur) <= d2(q, cur);
    const to = fwd ? q : p;
    const last = i === segs.length - 1;
    if (s.kind === 'arc') {
      const m = arcMid(s);
      if (last) pen = pen.threePointsArcTo([start.x, start.y], [m.x, m.y]);
      else pen = pen.threePointsArcTo([to.x, to.y], [m.x, m.y]);
    } else if (!last) pen = pen.lineTo([to.x, to.y]);
    cur = to;
  });
  return pen.close();
}

function contains(outer: Closed, inner: Closed): boolean {
  const ip = loopPts(shapeLoop(inner), 24), op = loopPts(shapeLoop(outer), 96);
  const inPoly = (p: Point) => { let r = false; for (let i = 0, j = op.length - 1; i < op.length; j = i++) { const a = op[i], b = op[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) r = !r; } return r; };
  return ip.every(inPoly) && ip.length > 0 && !(inner.kind === 'loop' && outer.kind === 'loop' && inner.members.some((m) => outer.members.includes(m)));
}

/** The closed profile `id` belongs to, with directly-nested closed profiles cut out as holes. */
export function profileDrawing(rc: typeof RC, shapes: Shape[], id: string): RC.Drawing {
  const all = closedProfiles(shapes);
  const c = closedFor(shapes, id, all);
  if (!c) throw new Error('The profile isn’t a closed shape any more — close the outline (or pick another profile) and the feature will rebuild.');
  let d = outline(rc, shapes, c);
  const inner = all.filter((o) => o !== c && contains(c, o));
  const direct = inner.filter((o) => !inner.some((p) => p !== o && contains(p, o)));
  for (const h of direct) d = d.cut(outline(rc, shapes, h));
  void TOL;
  return d;
}
