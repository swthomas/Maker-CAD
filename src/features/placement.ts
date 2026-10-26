/** Default placement for features that need a sketch position (holes). */
import { loopContaining } from '../sketch/profiles';
import type { Feature } from './types';
import type { Shape } from '../types';

type P = { x: number; y: number };
/** Area centroid of a closed profile (rect, circle, or a closed line/arc chain), or null. */
export function profileCentroid(shapes: Shape[], id: string): P | null {
  const s = shapes.find((x) => x.id === id);
  if (!s) return null;
  if (s.kind === 'rect') return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
  if (s.kind === 'circle') return { x: s.cx, y: s.cy };
  const loop = loopContaining(shapes, id);
  if (!loop || loop.pts.length < 3) return null;
  let a = 0, cx = 0, cy = 0;
  loop.pts.forEach((p, i) => { const q = loop.pts[(i + 1) % loop.pts.length]; const c = p.x * q.y - q.x * p.y; a += c; cx += (p.x + q.x) * c; cy += (p.y + q.y) * c; });
  if (Math.abs(a) < 1e-12) return null;
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

/** Where a new hole goes when no circles are selected: the centroid of the selected profile, else of the profile the
 * first extrude in the timeline used, else of the first closed shape in the sketch. Never a blind (0, 0). */
export function defaultHolePoint(shapes: Shape[], selection: string[], features: Feature[]): P | null {
  for (const id of selection) { const c = profileCentroid(shapes, id); if (c) return c; }
  for (const f of features) if ((f.type === 'extrude' || f.type === 'revolve') && !f.suppressed) { const c = profileCentroid(shapes, f.profile); if (c) return c; }
  for (const s of shapes) if (!(s as { construction?: boolean }).construction) { const c = profileCentroid(shapes, s.id); if (c) return c; }
  return null;
}
