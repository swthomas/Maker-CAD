import { qRotate, sub, v3, type Quat, type Vec3 } from '../../src/geom3';
import type { PosedPart } from '../../src/recliner';

export function axesOf(r: Quat): [Vec3, Vec3, Vec3] {
  return [qRotate(r, v3(1, 0, 0)), qRotate(r, v3(0, 1, 0)), qRotate(r, v3(0, 0, 1))];
}
export function halfExtents(part: PosedPart): Vec3 {
  if (part.kind === 'cylinder') return v3(part.size.x, part.size.y / 2, part.size.x);
  return v3(part.size.x / 2, part.size.y / 2, part.size.z / 2);
}

/** Separating-axis OBB test; `inflate` grows (or, if negative, shrinks) both boxes on every axis. */
export function obbOverlap(a: PosedPart, b: PosedPart, inflate = 0): boolean {
  const Aa = axesOf(a.rotation);
  const Ab = axesOf(b.rotation);
  const ha0 = halfExtents(a);
  const hb0 = halfExtents(b);
  const haA = [ha0.x + inflate, ha0.y + inflate, ha0.z + inflate];
  const hbA = [hb0.x + inflate, hb0.y + inflate, hb0.z + inflate];
  const t = sub(b.position, a.position);
  const R: number[][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const AbsR: number[][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      R[i][j] = Aa[i].x * Ab[j].x + Aa[i].y * Ab[j].y + Aa[i].z * Ab[j].z;
      AbsR[i][j] = Math.abs(R[i][j]) + 1e-8;
    }
  }
  const tA = [0, 1, 2].map((i) => t.x * Aa[i].x + t.y * Aa[i].y + t.z * Aa[i].z);
  for (let i = 0; i < 3; i++) {
    const rb = hbA[0] * AbsR[i][0] + hbA[1] * AbsR[i][1] + hbA[2] * AbsR[i][2];
    if (Math.abs(tA[i]) > haA[i] + rb) return false;
  }
  for (let j = 0; j < 3; j++) {
    const ra = haA[0] * AbsR[0][j] + haA[1] * AbsR[1][j] + haA[2] * AbsR[2][j];
    const tj = tA[0] * R[0][j] + tA[1] * R[1][j] + tA[2] * R[2][j];
    if (Math.abs(tj) > ra + hbA[j]) return false;
  }
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const i1 = (i + 1) % 3, i2 = (i + 2) % 3, j1 = (j + 1) % 3, j2 = (j + 2) % 3;
      const ra = haA[i1] * AbsR[i2][j] + haA[i2] * AbsR[i1][j];
      const rb = hbA[j1] * AbsR[i][j2] + hbA[j2] * AbsR[i][j1];
      const tij = tA[i2] * R[i1][j] - tA[i1] * R[i2][j];
      if (Math.abs(tij) > ra + rb) return false;
    }
  }
  return true;
}

/** Approximate clearance (mm) via bisection on inflation; 0 if overlapping. Capped at `cap`. */
export function clearance(a: PosedPart, b: PosedPart, cap = 100): number {
  if (obbOverlap(a, b, 0)) return 0;
  let lo = 0, hi = cap;
  if (!obbOverlap(a, b, hi / 2)) return cap;
  for (let k = 0; k < 18; k++) {
    const m = (lo + hi) / 2;
    if (obbOverlap(a, b, m / 2)) hi = m;
    else lo = m;
  }
  return lo;
}

export { xPrism, exactClearance } from '../../src/clearance';
