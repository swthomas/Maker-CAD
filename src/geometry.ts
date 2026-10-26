import type { CircleShape, Point, RectShape, Shape } from './types';
import { arcEnd, arcStart, nearestOn } from './sketch/geom2';

export function dist(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function rectBounds(r: RectShape): { x: number; y: number; w: number; h: number } {
  const x = Math.min(r.x, r.x + r.w);
  const y = Math.min(r.y, r.y + r.h);
  const w = Math.abs(r.w);
  const h = Math.abs(r.h);
  return { x, y, w, h };
}

export function normalizeRect(r: RectShape): RectShape {
  const b = rectBounds(r);
  return { ...r, x: b.x, y: b.y, w: b.w, h: b.h };
}

export function shapeEndpoints(shape: Shape): Point[] {
  switch (shape.kind) {
    case 'line':
      return [shape.a, shape.b];
    case 'rect': {
      const b = rectBounds(shape);
      return [
        { x: b.x, y: b.y },
        { x: b.x + b.w, y: b.y },
        { x: b.x + b.w, y: b.y + b.h },
        { x: b.x, y: b.y + b.h },
      ];
    }
    case 'circle':
      return [
        { x: shape.cx + shape.r, y: shape.cy },
        { x: shape.cx - shape.r, y: shape.cy },
        { x: shape.cx, y: shape.cy + shape.r },
        { x: shape.cx, y: shape.cy - shape.r },
        { x: shape.cx, y: shape.cy },
      ];
    case 'arc':
      return [arcStart(shape), arcEnd(shape), { x: shape.cx, y: shape.cy }];
  }
}

export function hitTest(shape: Shape, p: Point, tol: number): boolean {
  switch (shape.kind) {
    case 'line': {
      const d = distToSegment(p, shape.a, shape.b);
      return d <= tol;
    }
    case 'rect': {
      const b = rectBounds(shape);
      const inside =
        p.x >= b.x - tol &&
        p.x <= b.x + b.w + tol &&
        p.y >= b.y - tol &&
        p.y <= b.y + b.h + tol;
      if (!inside) return false;
      const nearEdge =
        Math.abs(p.x - b.x) <= tol ||
        Math.abs(p.x - (b.x + b.w)) <= tol ||
        Math.abs(p.y - b.y) <= tol ||
        Math.abs(p.y - (b.y + b.h)) <= tol;
      const fullyInside =
        p.x > b.x + tol &&
        p.x < b.x + b.w - tol &&
        p.y > b.y + tol &&
        p.y < b.y + b.h - tol;
      return nearEdge || fullyInside;
    }
    case 'circle': {
      const d = dist(p, { x: shape.cx, y: shape.cy });
      return Math.abs(d - shape.r) <= tol || d <= shape.r;
    }
    case 'arc':
      return nearestOn(shape, p).d <= tol;
  }
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

export function moveShape(shape: Shape, dx: number, dy: number): Shape {
  switch (shape.kind) {
    case 'line':
      return {
        ...shape,
        a: { x: shape.a.x + dx, y: shape.a.y + dy },
        b: { x: shape.b.x + dx, y: shape.b.y + dy },
      };
    case 'rect':
      return { ...shape, x: shape.x + dx, y: shape.y + dy };
    case 'circle':
    case 'arc':
      return { ...shape, cx: shape.cx + dx, cy: shape.cy + dy };
  }
}

export function sizeLabel(shape: Shape): string {
  switch (shape.kind) {
    case 'line': {
      const len = dist(shape.a, shape.b);
      return `Length ${fmt(len)}`;
    }
    case 'rect': {
      const b = rectBounds(shape);
      return `W ${fmt(b.w)}  ×  H ${fmt(b.h)}`;
    }
    case 'circle':
      return `Ø ${fmt(shape.r * 2)}  (r ${fmt(shape.r)})`;
    case 'arc':
      return `Arc R ${fmt(shape.r)} · ${fmt(((shape.a1 - shape.a0) * 180) / Math.PI)}°`;
  }
}

export function fmt(n: number): string {
  const v = Math.round(n * 100) / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

export function isClosedExtrudable(shape: Shape): shape is RectShape | CircleShape {
  if (shape.construction) return false;
  if (shape.kind === 'rect') {
    const b = rectBounds(shape);
    return b.w > 0 && b.h > 0;
  }
  if (shape.kind === 'circle') return shape.r > 0;
  return false;
}
