/** 2D helpers for flat parts: canonical orientation, signatures, ligament checks. */
import { circlePts, signedArea, type Pt } from '../csg';
import type { Loop } from '../bodies';
import type { FlatOutline } from './types';

export const ARC_SEGMENTS = 96;
const loopPoints = (l: Loop, seg = ARC_SEGMENTS): Pt[] => (l.kind === 'circle' ? circlePts(l.cx, l.cy, l.r, seg) : l.pts);

export function outlinePoints(o: FlatOutline): Pt[] {
  return loopPoints(o.outer);
}

function hull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cr = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: Pt[] = [], up: Pt[] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

function mapLoop(l: Loop, f: (p: Pt) => Pt): Loop {
  if (l.kind === 'circle') { const c = f({ x: l.cx, y: l.cy }); return { kind: 'circle', cx: c.x, cy: c.y, r: l.r }; }
  return { kind: 'poly', pts: l.pts.map(f) };
}
export function mapOutline(o: FlatOutline, f: (p: Pt) => Pt): FlatOutline {
  return { outer: mapLoop(o.outer, f), holes: o.holes.map((h) => mapLoop(h, f)) };
}

/** Rotate to the minimum-area bounding rectangle (long side along X), then move the bbox corner to (0, 0). */
export function canonicalize(o: FlatOutline): FlatOutline {
  return mapOutline(o, canonicalFrame(o));
}

/** The rigid map canonicalize() applies (rotation, then bbox corner → origin), for geometry that rides along (exact arcs). */
export function canonicalFrame(o: FlatOutline): (p: Pt) => Pt {
  const h = hull(outlinePoints(o));
  let best = { area: Infinity, ang: 0 };
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    const ang = -Math.atan2(b.y - a.y, b.x - a.x);
    const c = Math.cos(ang), s = Math.sin(ang);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of h) { const x = p.x * c - p.y * s, y = p.x * s + p.y * c; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    let area = (x1 - x0) * (y1 - y0), A = ang;
    if (y1 - y0 > x1 - x0) A += Math.PI / 2;
    // Prefer axis-aligned results when equal (keeps rectangles exactly rectangular).
    area = Math.round(area * 1e4) / 1e4;
    if (area < best.area - 1e-6 || (Math.abs(area - best.area) <= 1e-6 && Math.abs(Math.sin(2 * A)) < Math.abs(Math.sin(2 * best.ang)))) best = { area, ang: A };
  }
  const c = Math.cos(best.ang), s = Math.sin(best.ang);
  const snap = (v: number) => (Math.abs(v - Math.round(v)) < 1e-7 ? Math.round(v) : v);
  const rotate = (p: Pt) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c });
  const pts = outlinePoints(mapOutline(o, rotate));
  const x0 = Math.min(...pts.map((p) => p.x)), y0 = Math.min(...pts.map((p) => p.y));
  return (p) => { const r = rotate(p); return { x: snap(r.x - x0), y: snap(r.y - y0) }; };
}

export function outlineBBox(o: FlatOutline): { w: number; h: number } {
  const pts = outlinePoints(o);
  return { w: Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x)), h: Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y)) };
}

const loopArea = (l: Loop) => (l.kind === 'circle' ? Math.PI * l.r * l.r : Math.abs(signedArea(l.pts)));
const loopPerim = (l: Loop) => {
  if (l.kind === 'circle') return 2 * Math.PI * l.r;
  let s = 0;
  for (let i = 0; i < l.pts.length; i++) { const a = l.pts[i], b = l.pts[(i + 1) % l.pts.length]; s += Math.hypot(b.x - a.x, b.y - a.y); }
  return s;
};
const centroid = (l: Loop): Pt => {
  if (l.kind === 'circle') return { x: l.cx, y: l.cy };
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < l.pts.length; i++) { const p = l.pts[i], q = l.pts[(i + 1) % l.pts.length]; const k = p.x * q.y - q.x * p.y; a += k; cx += (p.x + q.x) * k; cy += (p.y + q.y) * k; }
  return { x: cx / (3 * a), y: cy / (3 * a) };
};

/** Rigid-motion- and mirror-invariant fingerprint of a flat outline (identical parts → identical string). */
export function outlineSignature(o: FlatOutline): string {
  const r1 = (v: number) => (Math.round(v * 2) / 2).toFixed(1);
  const c = centroid(o.outer);
  const holes = o.holes.map((h) => {
    const hc = centroid(h);
    return `${h.kind[0]}${r1(Math.sqrt(loopArea(h)))}@${r1(Math.hypot(hc.x - c.x, hc.y - c.y))}`;
  }).sort();
  // The pairwise hole-distance multiset pins the hole pattern down beyond centroid distances.
  const hc = o.holes.map(centroid);
  const pair: string[] = [];
  for (let i = 0; i < hc.length; i++) for (let j = i + 1; j < hc.length; j++) pair.push(r1(Math.hypot(hc[i].x - hc[j].x, hc[i].y - hc[j].y)));
  pair.sort();
  return `A${Math.round(loopArea(o.outer))}|P${Math.round(loopPerim(o.outer))}|${holes.join(',')}|${pair.join(',')}`;
}

/** Smallest material web (mm) between each hole and the outer edge or another hole. */
export function minLigament(o: FlatOutline): { value: number; where: string } {
  const outer = loopPoints(o.outer);
  const holes = o.holes.map((h) => loopPoints(h));
  let best = { value: Infinity, where: '' };
  const segDist = (p: Pt, a: Pt, b: Pt) => {
    const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  };
  const loopDist = (A: Pt[], B: Pt[]) => {
    let m = Infinity;
    for (const p of A) for (let i = 0; i < B.length; i++) m = Math.min(m, segDist(p, B[i], B[(i + 1) % B.length]));
    return m;
  };
  holes.forEach((h, i) => {
    const d = loopDist(h, outer);
    if (d < best.value) best = { value: d, where: `hole ${i + 1} to edge` };
    for (let j = i + 1; j < holes.length; j++) {
      const d2 = loopDist(h, holes[j]);
      if (d2 < best.value) best = { value: d2, where: `holes ${i + 1}–${j + 1}` };
    }
  });
  return best;
}
