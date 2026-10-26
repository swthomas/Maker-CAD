/** Pure, DOM-free shape math for typed dimensions and the properties panel (all values in mm / degrees). */
import { dist, normalizeRect, rectBounds } from './geometry';
import type { CircleShape, LineShape, Point, RectShape, Shape } from './types';

export type FieldKey = 'x1' | 'y1' | 'x2' | 'y2' | 'len' | 'ang' | 'x' | 'y' | 'w' | 'h' | 'cx' | 'cy' | 'dia' | 'r' | 'a0' | 'sweep';
export interface FieldDef {
  key: FieldKey;
  label: string;
  kind: 'len' | 'angle';
  value: number;
  disabled?: boolean;
}

export function lineAngleDeg(a: Point, b: Point): number {
  const d = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  return Math.abs(d) < 1e-9 ? 0 : d;
}

function polar(a: Point, len: number, angDeg: number): Point {
  const r = (angDeg * Math.PI) / 180;
  const c = Math.cos(r), s = Math.sin(r);
  // Snap tiny float noise so typed 90° gives an exactly vertical line.
  const cl = Math.abs(c) < 1e-12 ? 0 : c;
  const sl = Math.abs(s) < 1e-12 ? 0 : s;
  return { x: a.x + len * cl, y: a.y + len * sl };
}

export function shapeFields(shape: Shape): FieldDef[] {
  if (shape.kind === 'line') {
    const constrained = !!shape.constraint;
    return [
      { key: 'x1', label: 'X1', kind: 'len', value: shape.a.x },
      { key: 'y1', label: 'Y1', kind: 'len', value: shape.a.y },
      { key: 'x2', label: 'X2', kind: 'len', value: shape.b.x, disabled: shape.constraint === 'v' },
      { key: 'y2', label: 'Y2', kind: 'len', value: shape.b.y, disabled: shape.constraint === 'h' },
      { key: 'len', label: 'Length', kind: 'len', value: dist(shape.a, shape.b), disabled: !!shape.lockLength },
      { key: 'ang', label: 'Angle°', kind: 'angle', value: lineAngleDeg(shape.a, shape.b), disabled: constrained },
    ];
  }
  if (shape.kind === 'rect') {
    const b = rectBounds(shape);
    return [
      { key: 'x', label: 'X', kind: 'len', value: b.x },
      { key: 'y', label: 'Y', kind: 'len', value: b.y },
      { key: 'w', label: 'Width', kind: 'len', value: b.w },
      { key: 'h', label: 'Height', kind: 'len', value: b.h },
    ];
  }
  if (shape.kind === 'arc') {
    const deg = (r: number) => (r * 180) / Math.PI;
    return [
      { key: 'cx', label: 'Center X', kind: 'len', value: shape.cx },
      { key: 'cy', label: 'Center Y', kind: 'len', value: shape.cy },
      { key: 'r', label: 'Radius', kind: 'len', value: shape.r },
      { key: 'a0', label: 'Start°', kind: 'angle', value: deg(shape.a0) },
      { key: 'sweep', label: 'Sweep°', kind: 'angle', value: deg(shape.a1 - shape.a0) },
    ];
  }
  return [
    { key: 'cx', label: 'Center X', kind: 'len', value: shape.cx },
    { key: 'cy', label: 'Center Y', kind: 'len', value: shape.cy },
    { key: 'dia', label: 'Ø', kind: 'len', value: shape.r * 2 },
  ];
}

/** Enforce a line's persistent constraints. `anchor` says which end the user just edited (kept fixed). */
export function enforceLine(line: LineShape, anchor: 'a' | 'b' = 'a', keepLen?: number): LineShape {
  let { a, b } = line;
  if (line.constraint === 'h') {
    if (anchor === 'a') b = { x: b.x, y: a.y };
    else a = { x: a.x, y: b.y };
  } else if (line.constraint === 'v') {
    if (anchor === 'a') b = { x: a.x, y: b.y };
    else a = { x: b.x, y: a.y };
  }
  if (line.lockLength && keepLen !== undefined && keepLen > 0) {
    const fixed = anchor === 'a' ? a : b;
    const free = anchor === 'a' ? b : a;
    let dx = free.x - fixed.x, dy = free.y - fixed.y;
    let d = Math.hypot(dx, dy);
    if (d < 1e-9) {
      dx = line.constraint === 'v' ? 0 : 1;
      dy = line.constraint === 'v' ? 1 : 0;
      d = 1;
    }
    const p = { x: fixed.x + (dx / d) * keepLen, y: fixed.y + (dy / d) * keepLen };
    if (anchor === 'a') b = p;
    else a = p;
  }
  return { ...line, a, b };
}

/** Apply one edited field. Returns null if the value is invalid (e.g. non-positive size). */
export function applyField(shape: Shape, key: FieldKey, value: number): Shape | null {
  if (!Number.isFinite(value)) return null;
  if (shape.kind === 'line') {
    const len0 = dist(shape.a, shape.b);
    const ang0 = lineAngleDeg(shape.a, shape.b);
    switch (key) {
      case 'x1':
      case 'y1': {
        if (shape.lockLength) {
          // Fixed length: editing the start translates the whole line.
          const dx = key === 'x1' ? value - shape.a.x : 0;
          const dy = key === 'y1' ? value - shape.a.y : 0;
          return { ...shape, a: { x: shape.a.x + dx, y: shape.a.y + dy }, b: { x: shape.b.x + dx, y: shape.b.y + dy } };
        }
        const a = key === 'x1' ? { x: value, y: shape.a.y } : { x: shape.a.x, y: value };
        return enforceLine({ ...shape, a }, 'a');
      }
      case 'x2':
      case 'y2': {
        const b = key === 'x2' ? { x: value, y: shape.b.y } : { x: shape.b.x, y: value };
        return enforceLine({ ...shape, b }, 'a', shape.lockLength ? len0 : undefined);
      }
      case 'len':
        if (value <= 0 || shape.lockLength) return null;
        return { ...shape, b: polar(shape.a, value, len0 > 1e-9 ? ang0 : shape.constraint === 'v' ? 90 : 0) };
      case 'ang':
        if (shape.constraint) return null;
        return { ...shape, b: polar(shape.a, len0, value) };
      default:
        return null;
    }
  }
  if (shape.kind === 'rect') {
    const b = rectBounds(shape);
    const next = { ...b, [key]: value } as { x: number; y: number; w: number; h: number };
    if (!['x', 'y', 'w', 'h'].includes(key) || next.w <= 0 || next.h <= 0) return null;
    return { ...shape, ...next };
  }
  if (shape.kind === 'arc') {
    const rad = (value * Math.PI) / 180;
    if (key === 'cx') return { ...shape, cx: value };
    if (key === 'cy') return { ...shape, cy: value };
    if (key === 'r') return value > 0 ? { ...shape, r: value } : null;
    if (key === 'a0') return { ...shape, a0: rad, a1: rad + (shape.a1 - shape.a0) };
    if (key === 'sweep') return value > 0 && value <= 360 ? { ...shape, a1: shape.a0 + rad } : null;
    return null;
  }
  if (key === 'cx') return { ...shape, cx: value };
  if (key === 'cy') return { ...shape, cy: value };
  if (key === 'dia') return value > 0 ? { ...shape, r: value / 2 } : null;
  return null;
}

// ——— Typed dimensions while drawing (unfilled values come from the live cursor) ———
export function lineFromTyped(id: string, a: Point, live: Point, len?: number | null, angDeg?: number | null): LineShape | null {
  const L = len ?? dist(a, live);
  const A = angDeg ?? lineAngleDeg(a, live);
  if (!(L > 0)) return null;
  return { id, kind: 'line', a: { ...a }, b: polar(a, L, A) };
}

export function rectFromTyped(id: string, s: Point, live: Point, w?: number | null, h?: number | null): RectShape | null {
  const sx = Math.sign(live.x - s.x) || 1;
  const sy = Math.sign(live.y - s.y) || 1;
  const W = w ?? Math.abs(live.x - s.x);
  const H = h ?? Math.abs(live.y - s.y);
  if (!(W > 0) || !(H > 0)) return null;
  return normalizeRect({ id, kind: 'rect', x: s.x, y: s.y, w: sx * W, h: sy * H });
}

export function circleFromTyped(id: string, c: Point, live: Point, dia?: number | null): CircleShape | null {
  const D = dia ?? 2 * dist(c, live);
  if (!(D > 0)) return null;
  return { id, kind: 'circle', cx: c.x, cy: c.y, r: D / 2 };
}

/** Turn an H/V constraint on (keeping the start point and length, flipping to the nearer direction) or off. */
export function setLineConstraint(line: LineShape, c: 'h' | 'v' | null): LineShape {
  const next: LineShape = { ...line };
  if (!c) {
    delete next.constraint;
    return next;
  }
  next.constraint = c;
  const len = dist(line.a, line.b) || 1;
  const dx = line.b.x - line.a.x, dy = line.b.y - line.a.y;
  next.b = c === 'h' ? { x: line.a.x + (dx < 0 ? -len : len), y: line.a.y } : { x: line.a.x, y: line.a.y + (dy < 0 ? -len : len) };
  return next;
}
