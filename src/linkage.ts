import { assemblySign, circleCircle, type YZ } from './geom3';

/**
 * Planar 4-bar in the side plane (Y up, Z forward), millimetres.
 * Crank angle psi is measured from +Z toward +Y:
 *   A = O2 + (crank * sin psi, crank * cos psi).
 * One assembly mode, chosen by a constant signed triangle and held
 * across the sweep (no branch flip).
 */
export interface FourBar {
  /** Crank ground pivot O2. */
  crankPivot: YZ;
  /** Rocker ground pivot O4. */
  rockerPivot: YZ;
  crank: number;
  coupler: number;
  rocker: number;
  /** Crank angle at recline t=0 and t=1 (radians). */
  psi0: number;
  psi1: number;
  /** +1 or -1, the assembly mode kept for the whole travel. */
  branch: 1 | -1;
  /** Footboard center offset along the coupler, from its midpoint, toward B. */
  along: number;
  /** Footboard center offset along the coupler normal (local +Y). */
  offset: number;
}

export interface LinkagePose {
  psi: number;
  A: YZ;
  B: YZ;
  /** Hinge angle about +X that aims local +Z from O2 along the crank. */
  crankAngle: number;
  /** Coupler hinge angle relative to the crank frame. */
  couplerAngle: number;
  /** Rocker hinge angle about +X at O4. */
  rockerAngle: number;
  branch: number;
  /** Separation of the two circle intersections (0 at a singularity). */
  separation: number;
  footboard: YZ;
  /** Angle of the footboard top face away from horizontal (radians, 0 = level). */
  topFaceAngle: number;
  /** World +Y component of the top-face normal (positive means face up). */
  topNormalY: number;
}

function hingeAngleFor(dirY: number, dirZ: number): number {
  // Local +Z rotated about +X by θ lands on (y, z) = (-sin θ, cos θ) * len.
  return Math.atan2(-dirY, dirZ);
}

export function solveFourBar(bar: FourBar, t: number): LinkagePose | null {
  const psi = bar.psi0 + (bar.psi1 - bar.psi0) * t;
  const A: YZ = {
    y: bar.crankPivot.y + bar.crank * Math.sin(psi),
    z: bar.crankPivot.z + bar.crank * Math.cos(psi),
  };
  const hits = circleCircle(A, bar.coupler, bar.rockerPivot, bar.rocker);
  if (!hits) return null;
  const separation = Math.hypot(hits[0].z - hits[1].z, hits[0].y - hits[1].y);
  let chosen: YZ | null = null;
  let branch = 0;
  for (const hit of hits) {
    const sign = assemblySign(bar.rockerPivot, A, hit) || bar.branch;
    if (sign === bar.branch) {
      chosen = hit;
      branch = sign;
    }
  }
  if (!chosen || branch === 0) return null;
  const B = chosen;
  const dy = B.y - A.y;
  const dz = B.z - A.z;
  const clen = Math.hypot(dy, dz);
  if (clen < 1e-8) return null;
  const uy = dy / clen;
  const uz = dz / clen;
  // v = local +Y of the coupler = rotate u by +90° in YZ so that a +Z coupler has +Y up.
  const vy = uz;
  const vz = -uy;
  const footboard: YZ = {
    y: (A.y + B.y) / 2 + bar.along * uy + bar.offset * vy,
    z: (A.z + B.z) / 2 + bar.along * uz + bar.offset * vz,
  };
  const topNormalY = vy;
  const topFaceAngle = Math.acos(Math.min(1, Math.abs(topNormalY)));
  const crankAngle = -psi;
  const couplerAbs = hingeAngleFor(dy, dz);
  const rockerDy = B.y - bar.rockerPivot.y;
  const rockerDz = B.z - bar.rockerPivot.z;
  return {
    psi,
    A,
    B,
    crankAngle,
    couplerAngle: couplerAbs - crankAngle,
    rockerAngle: hingeAngleFor(rockerDy, rockerDz),
    branch,
    separation,
    footboard,
    topFaceAngle,
    topNormalY,
  };
}
