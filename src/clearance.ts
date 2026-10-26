/** Exact clearance between X-prisms (boxes turned about X, cylinders along X); cylinders with a YZ-plane axis use their bounding box (conservative). */
import { qRotate, v3, type Quat, type Vec3 } from './geom3';
import type { PosedPart } from './recliner';

function axesOf(r: Quat): [Vec3, Vec3, Vec3] {
  return [qRotate(r, v3(1, 0, 0)), qRotate(r, v3(0, 1, 0)), qRotate(r, v3(0, 0, 1))];
}
function halfExtents(part: PosedPart): Vec3 {
  if (part.kind === 'cylinder') return v3(part.size.x, part.size.y / 2, part.size.x);
  return v3(part.size.x / 2, part.size.y / 2, part.size.z / 2);
}

type P2 = { y: number; z: number };
/** If the part is a prism along world X (box with local X ∥ X, or cylinder with local Y ∥ X), its x-interval + YZ section. */
export function xPrism(part: PosedPart): { x0: number; x1: number; poly?: P2[]; circle?: { c: P2; r: number } } | null {
  const ax = axesOf(part.rotation);
  const h = halfExtents(part);
  const tol = 1e-6;
  if (part.kind === 'cylinder') {
    if (Math.abs(Math.abs(ax[1].x) - 1) > tol) {
      // Cylinder whose axis lies in the YZ plane (e.g. the gas spring): use its bounding box, an X-prism that contains it (conservative).
      const xi = Math.abs(Math.abs(ax[0].x) - 1) < tol ? 0 : Math.abs(Math.abs(ax[2].x) - 1) < tol ? 2 : -1;
      if (xi < 0 || Math.abs(ax[1].x) > tol) return null;
      const wv = ax[2 - xi], c = { y: part.position.y, z: part.position.z }, r = part.size.x;
      const u = { y: ax[1].y * h.y, z: ax[1].z * h.y }, w = { y: wv.y * r, z: wv.z * r };
      const poly = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => ({ y: c.y + a * u.y + b * w.y, z: c.z + a * u.z + b * w.z }));
      return { x0: part.position.x - r, x1: part.position.x + r, poly };
    }
    return { x0: part.position.x - h.y, x1: part.position.x + h.y, circle: { c: { y: part.position.y, z: part.position.z }, r: part.size.x } };
  }
  if (Math.abs(Math.abs(ax[0].x) - 1) > tol) return null;
  const c = { y: part.position.y, z: part.position.z };
  const u = { y: ax[1].y * h.y, z: ax[1].z * h.y }, w = { y: ax[2].y * h.z, z: ax[2].z * h.z };
  const poly = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => ({ y: c.y + a * u.y + b * w.y, z: c.z + a * u.z + b * w.z }));
  return { x0: part.position.x - h.x, x1: part.position.x + h.x, poly };
}
function segPt2(p: P2, a: P2, b: P2): number {
  const dy = b.y - a.y, dz = b.z - a.z, L = dy * dy + dz * dz;
  let t = L ? ((p.y - a.y) * dy + (p.z - a.z) * dz) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.y - a.y - t * dy, p.z - a.z - t * dz);
}
function inConvex(p: P2, poly: P2[]): boolean {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const c = (b.y - a.y) * (p.z - a.z) - (b.z - a.z) * (p.y - a.y);
    if (Math.abs(c) < 1e-12) continue;
    if (s === 0) s = Math.sign(c); else if (Math.sign(c) !== s) return false;
  }
  return true;
}
function segSeg2(a: P2, b: P2, c: P2, d: P2): number {
  const cr = (o: P2, p: P2, q: P2) => (p.y - o.y) * (q.z - o.z) - (p.z - o.z) * (q.y - o.y);
  const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d);
  if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
  return Math.min(segPt2(a, c, d), segPt2(b, c, d), segPt2(c, a, b), segPt2(d, a, b));
}
function polyPoly(A: P2[], B: P2[]): number {
  if (A.some((p) => inConvex(p, B)) || B.some((p) => inConvex(p, A))) return 0;
  let m = Infinity;
  for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) m = Math.min(m, segSeg2(A[i], A[(i + 1) % A.length], B[j], B[(j + 1) % B.length]));
  return m;
}
function polyCircle(A: P2[], c: P2, r: number): number {
  if (inConvex(c, A)) return 0;
  let m = Infinity;
  for (let i = 0; i < A.length; i++) m = Math.min(m, segPt2(c, A[i], A[(i + 1) % A.length]));
  return Math.max(0, m - r);
}
/**
 * Exact clearance (mm) between two parts when both are prisms along world X (every part of the recliner:
 * boxes turned only about X, cylinders with X axes); otherwise falls back to the conservative OBB bisection.
 * Cylinders are treated as true circles here (the OBB test treats them as squares).
 */
export function exactClearance(a: PosedPart, b: PosedPart, cap = 100): number {
  const A = xPrism(a), B = xPrism(b);
  if (!A || !B) throw new Error(`exactClearance: ${a.id} or ${b.id} is not an X-prism`);
  const xgap = Math.max(0, Math.max(A.x0, B.x0) - Math.min(A.x1, B.x1));
  let yz: number;
  if (A.poly && B.poly) yz = polyPoly(A.poly, B.poly);
  else if (A.poly && B.circle) yz = polyCircle(A.poly, B.circle.c, B.circle.r);
  else if (A.circle && B.poly) yz = polyCircle(B.poly, A.circle.c, A.circle.r);
  else yz = Math.max(0, Math.hypot(A.circle!.c.y - B.circle!.c.y, A.circle!.c.z - B.circle!.c.z) - A.circle!.r - B.circle!.r);
  return Math.min(cap, Math.hypot(xgap, yz));
}
