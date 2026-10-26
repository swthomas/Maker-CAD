import { shapeEndpoints } from './geometry';
import type { Point, Shape } from './types';

export const GRID = 10;

export function snapPoint(
  raw: Point,
  shapes: Shape[],
  opts: { grid: boolean; endpoints: boolean; excludeId?: string | null; step?: number; thresh?: number } = {
    grid: true,
    endpoints: true,
  },
): { point: Point; snappedTo: 'endpoint' | 'grid' | 'none' } {
  if (opts.endpoints) {
    let best: Point | null = null;
    let bestDist = Infinity;
    const thresh = opts.thresh ?? GRID * 0.75;
    for (const s of shapes) {
      if (opts.excludeId && s.id === opts.excludeId) continue;
      for (const ep of shapeEndpoints(s)) {
        const d = Math.hypot(raw.x - ep.x, raw.y - ep.y);
        if (d < bestDist && d <= thresh) {
          bestDist = d;
          best = ep;
        }
      }
    }
    if (best) return { point: { ...best }, snappedTo: 'endpoint' };
  }

  if (opts.grid) {
    return {
      point: {
        x: Math.round(raw.x / (opts.step ?? GRID)) * (opts.step ?? GRID) + 0,
        y: Math.round(raw.y / (opts.step ?? GRID)) * (opts.step ?? GRID) + 0,
      },
      snappedTo: 'grid',
    };
  }

  return { point: raw, snappedTo: 'none' };
}
