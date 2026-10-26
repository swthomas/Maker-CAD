/**
 * La-Z-Boy style one-lever recline mechanism, solved in the side (YZ) plane from ONE input: the lever angle φ.
 * Y up, Z forward (toward the feet), millimetres. Directions θ are measured from +Y toward +Z: (y, z) = (cos θ, sin θ).
 * Everything on the cross-shaft (lever + crank) turns by −φ, i.e. pulling the lever top back toward −Z.
 *
 * Bodies (per side): crank C0 (on the shaft) · drive link D · swing link S (ternary) · swing link R · coupler C
 * · footrest board B (with its side bracket) · fold link U · back link BL · back (with its steel lower arm).
 * Each loop is closed with the circle–circle solver from geom3, holding one assembly mode for the whole travel:
 *   1. N = O + rc·dir(γN − φ)                    crank pin (rigid on the shaft)
 *   2. J = cc(N, d ; G1, |J|)                    drive link turns S about G1          → S angle, E1, V
 *   3. F = cc(E1, e ; G2, r)                     S and R carry the coupler (near-parallelogram) → coupler angle, Q
 *   4. W = cc(V, u ; Q, |w − q|)                 fold link U turns the board about its hinge Q on the coupler
 *   5. P = cc(K, db ; H, rb)                     crank pin K → back link → back lower arm about H
 */
import { assemblySign, circleCircle, type YZ } from './geom3';

const DEG = Math.PI / 180;

export interface BackDrive {
  /** Crank pin K for the back link: radius from O and direction at φ = 0 (deg). */
  r2: number;
  g2: number;
  /** Back pivot (on the rear-post pivot bracket). */
  H: YZ;
  /** Back lower arm H → P length, and its direction in the back frame (deg from local +Y; 180 = straight down). */
  rb: number;
  alpha: number;
  /** Back link K → P length. */
  db: number;
  branch: 1 | -1;
}

export interface MechParams {
  /** Cross-shaft axis. */
  O: YZ;
  /** Crank pin N (drive link): radius, direction at φ = 0 (deg). */
  rc: number;
  gN: number;
  /** Drive link N → J. */
  d: number;
  /** Swing link S: ground pivot G1; coupler pin E1 at sE along local +Y; drive pin J and fold pin V in S-local (y along, z across). */
  G1: YZ;
  sE: number;
  J: YZ;
  V: YZ;
  /** Swing link R: ground pivot G2 → coupler pin F. */
  G2: YZ;
  r: number;
  /** Coupler: E1 → F vector and E1 → Q (board hinge) vector in the coupler frame (= world at φ = 0 and φ = φmax). */
  eF: YZ;
  eQ: YZ;
  /** Board frame: hinge Q and fold pin W in board-local coordinates (origin = centre of the board underside). */
  q: YZ;
  w: YZ;
  /** Fold link V → W. */
  u: number;
  phiMax: number;
  jBranch: 1 | -1;
  fBranch: 1 | -1;
  wBranch: 1 | -1;
  back: BackDrive;
}

export interface MechPose {
  phiDeg: number;
  N: YZ;
  J: YZ;
  E1: YZ;
  F: YZ;
  Q: YZ;
  V: YZ;
  W: YZ;
  K: YZ;
  P: YZ;
  /** Board rotation about +X (rad): 0 = level (pad up), +90° = stowed vertical (pad facing forward). */
  boardAngle: number;
  /** Board frame origin (centre of the board underside). */
  boardOrigin: YZ;
  /** Back recline past vertical (rad). */
  backAngle: number;
  /** Rotation about +X of each moving member's frame (rad). A bar's local +Y runs from its first pin to its second. */
  rot: { crank: number; drive: number; S: number; R: number; C: number; U: number; backLink: number; back: number; board: number };
  /** |actual − design| for every pin-to-pin distance, mm. */
  jointErrors: number[];
  /** sin of the transmission angle at each solved joint. */
  sinTx: { J: number; F: number; W: number; P: number };
}

export const dirAt = (thetaDeg: number): YZ => ({ y: Math.cos(thetaDeg * DEG), z: Math.sin(thetaDeg * DEG) });
export const thetaOf = (v: YZ) => Math.atan2(v.z, v.y);
/** Wrap an angle to (−π, π]. */
export const wrapPi = (a: number) => a - 2 * Math.PI * Math.ceil((a - Math.PI) / (2 * Math.PI));
export const sub = (a: YZ, b: YZ): YZ => ({ y: a.y - b.y, z: a.z - b.z });
export const add = (a: YZ, b: YZ): YZ => ({ y: a.y + b.y, z: a.z + b.z });
export const dist = (a: YZ, b: YZ) => Math.hypot(a.y - b.y, a.z - b.z);
export const len = (a: YZ) => Math.hypot(a.y, a.z);
/** Rotate a (y,z) vector by angle a about +X (same convention as qAxisAngle(+X, a)). */
export const rotYZ = (v: YZ, a: number): YZ => ({ y: v.y * Math.cos(a) - v.z * Math.sin(a), z: v.y * Math.sin(a) + v.z * Math.cos(a) });

function pick(c0: YZ, r0: number, c1: YZ, r1: number, base: YZ, from: YZ, branch: number): YZ | null {
  const hits = circleCircle(c0, r0, c1, r1);
  if (!hits) return null;
  for (const h of hits) if (assemblySign(base, from, h) === branch) return h;
  return null;
}
function sinAt(at: YZ, a: YZ, b: YZ): number {
  const u = sub(a, at), v = sub(b, at);
  return Math.abs(u.y * v.z - u.z * v.y) / (len(u) * len(v));
}

/** Pin-to-pin design lengths, in the order of MechPose.jointErrors. */
export function designLengths(p: MechParams) {
  const bd = p.back;
  const K0 = { y: bd.r2 * Math.cos(bd.g2 * DEG), z: bd.r2 * Math.sin(bd.g2 * DEG) };
  const N0 = { y: p.rc * Math.cos(p.gN * DEG), z: p.rc * Math.sin(p.gN * DEG) };
  return {
    'O–N crank': p.rc,
    'O–K crank': bd.r2,
    'N–K crank': dist(K0, N0),
    'N–J drive link': p.d,
    'G1–J swing S': len(p.J),
    'G1–E1 swing S': p.sE,
    'G1–V swing S': len(p.V),
    'J–E1 swing S': dist(p.J, { y: p.sE, z: 0 }),
    'G2–F swing R': p.r,
    'E1–F coupler': len(p.eF),
    'E1–Q coupler': len(p.eQ),
    'F–Q coupler': dist(p.eF, p.eQ),
    'V–W fold link': p.u,
    'Q–W board bracket': dist(p.q, p.w),
    'K–P back link': bd.db,
    'H–P back arm': bd.rb,
  };
}

export function solveMech(p: MechParams, phiDeg: number): MechPose | null {
  const phi = phiDeg * DEG;
  const N = add(p.O, { y: p.rc * Math.cos((p.gN - phiDeg) * DEG), z: p.rc * Math.sin((p.gN - phiDeg) * DEG) });
  const J = pick(N, p.d, p.G1, len(p.J), p.G1, N, p.jBranch);
  if (!J) return null;
  const aS = wrapPi(thetaOf(sub(J, p.G1)) - thetaOf(p.J));
  const E1 = add(p.G1, rotYZ({ y: p.sE, z: 0 }, aS));
  const V = add(p.G1, rotYZ(p.V, aS));
  const F = pick(E1, len(p.eF), p.G2, p.r, p.G2, E1, p.fBranch);
  if (!F) return null;
  const aC = wrapPi(thetaOf(sub(F, E1)) - thetaOf(p.eF));
  const Q = add(E1, rotYZ(p.eQ, aC));
  const qw = sub(p.w, p.q);
  const W = pick(V, p.u, Q, len(qw), Q, V, p.wBranch);
  if (!W) return null;
  const boardAngle = wrapPi(thetaOf(sub(W, Q)) - thetaOf(qw));
  const boardOrigin = sub(Q, rotYZ(p.q, boardAngle));

  const bd = p.back;
  const K = add(p.O, { y: bd.r2 * Math.cos((bd.g2 - phiDeg) * DEG), z: bd.r2 * Math.sin((bd.g2 - phiDeg) * DEG) });
  const P = pick(K, bd.db, bd.H, bd.rb, bd.H, K, bd.branch);
  if (!P) return null;
  const aBack = wrapPi(thetaOf(sub(P, bd.H)) - bd.alpha * DEG);

  const L = designLengths(p);
  const actual = [
    dist(N, p.O), dist(K, p.O), dist(N, K), dist(J, N), dist(J, p.G1), dist(E1, p.G1), dist(V, p.G1), dist(J, E1),
    dist(F, p.G2), dist(F, E1), dist(Q, E1), dist(Q, F), dist(W, V), dist(W, Q), dist(P, K), dist(P, bd.H),
  ];
  const jointErrors = Object.values(L).map((v, i) => Math.abs(actual[i] - v));
  return {
    phiDeg,
    N, J, E1, F, Q, V, W, K, P,
    boardAngle,
    boardOrigin,
    backAngle: -aBack,
    rot: {
      crank: -phi,
      drive: thetaOf(sub(J, N)),
      S: aS,
      R: thetaOf(sub(F, p.G2)),
      C: aC,
      U: thetaOf(sub(W, V)),
      backLink: thetaOf(sub(P, K)),
      back: aBack,
      board: boardAngle,
    },
    jointErrors,
    sinTx: { J: sinAt(J, N, p.G1), F: sinAt(F, E1, p.G2), W: sinAt(W, V, Q), P: sinAt(P, K, bd.H) },
  };
}
