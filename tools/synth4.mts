/**
 * Footrest + drive synthesis for the parallel-link (pantograph) footrest with fold link — design record.
 *   npx tsx tools/synth4.mts [seed] [restarts]          (env NS = samples per travel, IT = Nelder–Mead iterations)
 * Every candidate is exact at both ends by construction:
 *   · coupler pins E1, F translate by Q1 − Q0 → ground pivots on the perpendicular bisectors (t1, t2);
 *   · fold pin W lies on the line where |V0W0| = |V1W1| (linear in W);
 *   · crank phase solves |N0J0| = |N1J1|.
 * The search only shapes the motion in between (monotonic, well-conditioned, ≥ clearance to the frame in YZ).
 */
import { solveMech, thetaOf, rotYZ, add, sub, len, type MechParams } from '../src/mechanism.ts';
import { assemblySign, type YZ } from '../src/geom3.ts';

const DEG = Math.PI / 180;
type Rect = { z0: number; z1: number; y0: number; y1: number };
export const APRON: Rect = { z0: 246, z1: 294, y0: 330, y1: 380 };
export const FSTR: Rect = { z0: 256, z1: 284, y0: 24, y1: 60 };
export const SEAT: Rect = { z0: -245, z1: 322, y0: 359, y1: 520 };
const OBST = [APRON, FSTR, SEAT];
export const LEG_FACE = 294;
export const CUSHION_TOP = 438;
export const BOARD = { depth: 240, thick: 18, pad: 30 };
/** Board hinge axis in board-local coordinates (12 below the underside, 12 in from the near edge). */
export const QL: YZ = { y: -12, z: -108 };
export const POSE1 = { o: { y: CUSHION_TOP - BOARD.thick - BOARD.pad, z: 712 - BOARD.depth / 2 }, a: 0 };
const BAR_R = 15;
const dot = (a: YZ, b: YZ) => a.y * b.y + a.z * b.z;

function segPt(p: YZ, a: YZ, b: YZ) {
  const dy = b.y - a.y, dz = b.z - a.z, L = dy * dy + dz * dz;
  let t = L ? ((p.y - a.y) * dy + (p.z - a.z) * dz) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.y - (a.y + t * dy), p.z - (a.z + t * dz));
}
function segSeg(a: YZ, b: YZ, c: YZ, d: YZ) {
  const cr = (o: YZ, p: YZ, q: YZ) => (p.z - o.z) * (q.y - o.y) - (p.y - o.y) * (q.z - o.z);
  const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d);
  if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
  return Math.min(segPt(a, c, d), segPt(b, c, d), segPt(c, a, b), segPt(d, a, b));
}
const inRect = (p: YZ, r: Rect) => p.z > r.z0 && p.z < r.z1 && p.y > r.y0 && p.y < r.y1;
export function polyRect(poly: YZ[], r: Rect): number {
  if (poly.some((p) => inRect(p, r))) return 0;
  const rc: YZ[] = [{ y: r.y0, z: r.z0 }, { y: r.y0, z: r.z1 }, { y: r.y1, z: r.z1 }, { y: r.y1, z: r.z0 }];
  if (poly.length > 2) {
    const inPoly = (p: YZ) => {
      let s = 0;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        const c = Math.sign((b.z - a.z) * (p.y - a.y) - (b.y - a.y) * (p.z - a.z));
        if (s === 0) s = c; else if (c !== 0 && c !== s) return false;
      }
      return true;
    };
    if (rc.some(inPoly)) return 0;
  }
  let m = Infinity;
  const n = poly.length === 2 ? 1 : poly.length;
  for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) m = Math.min(m, segSeg(poly[i], poly[(i + 1) % poly.length], rc[j], rc[(j + 1) % 4]));
  return m;
}
export function boardPoly(o: YZ, ang: number): YZ[] {
  const c = Math.cos(ang), s = Math.sin(ang);
  const W = (ly: number, lz: number): YZ => ({ y: o.y + ly * c - lz * s, z: o.z + ly * s + lz * c });
  const h = BOARD.depth / 2, t = BOARD.thick + BOARD.pad;
  return [W(0, -h), W(0, h), W(t, h), W(t, -h)];
}
const perp = (v: YZ): YZ => ({ y: -v.z, z: v.y });
const scale = (v: YZ, s: number): YZ => ({ y: v.y * s, z: v.z * s });

/** x = [Q0y, Q0z, cy, cz, t1, eFy, eFz, t2, Vy, Vz, ws, Jy, Jz, Oy, Oz, rc, phiMax, gSel] */
export const NAMES = ['Q0y', 'Q0z', 'cy', 'cz', 't1', 'eFy', 'eFz', 't2', 'Vy', 'Vz', 'ws', 'Jy', 'Jz', 'Oy', 'Oz', 'rc', 'phiMax', 'gSel'];
export const LO = [268, 110, -60, -160, -500, -140, -140, -500, -200, -140, -250, -200, -140, 170, -200, 35, 44, 0];
export const HI = [315, 231, 260, 220, 500, 140, 140, 500, 260, 140, 250, 260, 140, 340, 200, 140, 58, 1];
export const GSEL = 17;
export function build(x: number[]): MechParams | null {
  const [Q0y, Q0z, cy, cz, t1, eFy, eFz, t2, Vy, Vz, ws, Jy, Jz, Oy, Oz, rc, phiMax, gSel] = x;
  const Q0 = { y: Q0y, z: Q0z };
  const Q1 = add(POSE1.o, QL);
  const c = { y: cy, z: cz }, eF = { y: eFy, z: eFz };
  const D = sub(Q1, Q0), nD = scale(perp(D), 1 / len(D));
  const E10 = sub(Q0, c), E11 = sub(Q1, c), F0 = add(E10, eF), F1 = add(E11, eF);
  const G1 = add(scale(add(E10, E11), 0.5), scale(nD, t1));
  const G2 = add(scale(add(F0, F1), 0.5), scale(nD, t2));
  const sE = len(sub(E10, G1)), r = len(sub(F0, G2));
  if (sE < 1 || r < 1) return null;
  const aS0 = thetaOf(sub(E10, G1)), aS1 = thetaOf(sub(E11, G1));
  const Vl = { y: Vy, z: Vz }, Jl = { y: Jy, z: Jz };
  const V0 = add(G1, rotYZ(Vl, aS0)), V1 = add(G1, rotYZ(Vl, aS1));
  // board: angle 90° stowed, 0 full; W = Q + R·m, m = w − q
  const A0 = 90 * DEG, A1 = 0;
  const a0 = sub(V0, Q0), a1 = sub(V1, Q1);
  const g = sub(rotYZ(a0, -A0), rotYZ(a1, -A1));
  const gl = len(g);
  if (gl < 1e-6) return null;
  const h = (dot(a0, a0) - dot(a1, a1)) / 2;
  const m = add(scale(g, h / (gl * gl)), scale(perp(g), ws / gl));
  const W0 = add(Q0, rotYZ(m, A0)), W1 = add(Q1, rotYZ(m, A1));
  const u = len(sub(V0, W0));
  if (Math.abs(u - len(sub(V1, W1))) > 1e-6) throw new Error('fold synthesis');
  const J0 = add(G1, rotYZ(Jl, aS0)), J1 = add(G1, rotYZ(Jl, aS1));
  const O = { y: Oy, z: Oz }, phi = phiMax * DEG;
  const b0 = sub(J0, O), b1 = sub(J1, O);
  const A = -2 * rc * b0.y + 2 * rc * (b1.y * Math.cos(phi) - b1.z * Math.sin(phi));
  const B = -2 * rc * b0.z + 2 * rc * (b1.y * Math.sin(phi) + b1.z * Math.cos(phi));
  const C = dot(b1, b1) - dot(b0, b0);
  const R = Math.hypot(A, B);
  if (R < 1e-9 || Math.abs(C) > R) return null;
  const base = Math.atan2(B, A), off = Math.acos(C / R);
  const gg = gSel < 0.5 ? base + off : base - off;
  const N0 = add(O, { y: rc * Math.cos(gg), z: rc * Math.sin(gg) });
  const N1 = add(O, { y: rc * Math.cos(gg - phi), z: rc * Math.sin(gg - phi) });
  const d = len(sub(J0, N0));
  const jB = assemblySign(G1, N0, J0), fB = assemblySign(G2, E10, F0), wB = assemblySign(Q0, V0, W0);
  if (!jB || !fB || !wB) return null;
  if (assemblySign(G1, N1, J1) !== jB || assemblySign(G2, E11, F1) !== fB || assemblySign(Q1, V1, W1) !== wB) return null;
  const Hb = { y: 430, z: -270 };
  return {
    O, rc, gN: gg / DEG, d, G1, sE, J: Jl, V: Vl, G2, r, eF, eQ: c, q: QL, w: add(QL, m), u, phiMax,
    jBranch: jB as 1 | -1, fBranch: fB as 1 | -1, wBranch: wB as 1 | -1,
    back: { r2: 1, g2: 0, H: Hb, rb: 50, alpha: 180, db: len(sub(O, Hb)), branch: 1 },
  };
}

function groundOK(G: YZ): number {
  // side plate: −230 ≤ z ≤ 240, 110 ≤ y ≤ 345 ; front-post bracket: 240 < z ≤ 280, 110 ≤ y ≤ 310
  const yMax = G.z > 240 ? 310 : 345;
  let v = 0;
  if (G.z > 280) v += (G.z - 280) ** 2;
  if (G.z < -230) v += (-230 - G.z) ** 2;
  if (G.y > yMax) v += (G.y - yMax) ** 2;
  if (G.y < 110) v += (110 - G.y) ** 2;
  return v;
}
export const BUCKETS: Record<string, number> = {};
const NS = Number(process.env.NS ?? 20);
export function score4(x: number[], report = false): number {
  let pen = 0;
  const Bk = (k: string, v: number) => { pen += v; if (report) BUCKETS[k] = (BUCKETS[k] ?? 0) + v; };
  if (report) for (const k of Object.keys(BUCKETS)) delete BUCKETS[k];
  let p: MechParams | null;
  try { p = build(x); } catch { return 1e10; }
  if (!p) return 1e10;
  LO.forEach((lo, i) => { if (i !== GSEL && x[i] < lo) Bk('bounds', 1e3 * (lo - x[i]) ** 2); if (i !== GSEL && x[i] > HI[i]) Bk('bounds', 1e3 * (x[i] - HI[i]) ** 2); });
  Bk('ground', 200 * (groundOK(p.G1) + groundOK(p.G2) + groundOK(p.O)));
  for (const [a, b] of [[p.G1, p.G2], [p.G1, p.O], [p.G2, p.O]] as [YZ, YZ][]) { const dd = len(sub(a, b)); if (dd < 50) Bk('spacing', 200 * (50 - dd) ** 2); }
  for (const [nm, v] of [['d', p.d], ['u', p.u], ['eF', len(p.eF)], ['J', len(p.J)], ['V', len(p.V)], ['sE', p.sE], ['r', p.r]] as [string, number][]) if (v < 45) Bk('len', 100 * (45 - v) ** 2);
  for (const [a, b] of [[p.J, { y: p.sE, z: 0 }], [p.V, { y: p.sE, z: 0 }], [p.J, p.V], [p.J, { y: 0, z: 0 }]] as [YZ, YZ][]) { const dd = len(sub(a, b)); if (dd < 36) Bk('holes', 100 * (36 - dd) ** 2); }
  { const dd = len(sub(p.w, p.q)); if (dd < 40) Bk('holes', 100 * (40 - dd) ** 2); }
  let prev = Infinity, fails = 0;
  for (let i = 0; i <= NS; i++) {
    const phi = (p.phiMax * i) / NS;
    const s = solveMech(p, phi);
    if (!s) { fails++; continue; }
    const ang = s.boardAngle;
    if (ang > prev - 1e-4) Bk('mono', 4e5 * (ang - prev + 1e-4) ** 2 + 20);
    prev = ang;
    for (const sn of [s.sinTx.J, s.sinTx.F, s.sinTx.W]) if (sn < 0.42) Bk('tx', 4e4 * (0.42 - sn) ** 2);
    const poly = boardPoly(s.boardOrigin, ang);
    const minY = Math.min(...poly.map((q) => q.y));
    if (minY < 40) Bk('board-floor', 10 * (40 - minY) ** 2);
    OBST.forEach((rr, ri) => { const dd = polyRect(poly, rr); if (dd < 6) Bk('board-obst' + ri, 50 * (6 - dd) ** 2); });
    for (let j = 0; j < 4; j++) { const dd = segPt(p.O, poly[j], poly[(j + 1) % 4]); if (dd < 35) Bk('board-tube', 10 * (35 - dd) ** 2); }
    const G1 = p.G1, G2 = p.G2, O = p.O;
    // [a, b, tubeRule]: 1 = must clear tube fully, 2 = attached at crank (clear except near N)
    const bars: [YZ, YZ, number][] = [
      [G1, s.E1, 1], [G1, s.J, 1], [G1, s.V, 1], [s.J, s.E1, 1], [s.V, s.E1, 1], [G2, s.F, 1], [s.E1, s.F, 1], [s.E1, s.Q, 1], [s.F, s.Q, 1],
      [s.V, s.W, 1], [s.Q, s.W, 1], [s.N, s.J, 2], [O, s.N, 0],
    ];
    for (const [a, b, tube] of bars) {
      OBST.forEach((rr, ri) => { const dd = polyRect([a, b], rr); if (dd < BAR_R + 4) Bk('bar-obst' + ri, 50 * (BAR_R + 4 - dd) ** 2); });
      for (const q of [a, b]) if (q.y < 46) Bk('bar-floor', 50 * (46 - q.y) ** 2);
      if (tube === 1) { const dd = segPt(O, a, b); if (dd < BAR_R + 21) Bk('bar-tube', 10 * (BAR_R + 21 - dd) ** 2); }
      if (tube === 2) { const dd = segPt(O, a, b); if (dd < 34) Bk('bar-tube', 10 * (34 - dd) ** 2); }
    }
    // x-stack L1 R+crank | L2 S | L3 drive | L4 coupler | L5 fold link | L6 board bracket: pins that pass through
    // intermediate layers must clear those members (bar half-width 12.5 + pin r 5 + 3 mm + 1.5 margin).
    {
      const Sb: [YZ, YZ][] = [[G1, s.E1], [G1, s.J], [G1, s.V], [s.J, s.E1], [s.V, s.E1]];
      const Cb: [YZ, YZ][] = [[s.E1, s.F], [s.E1, s.Q], [s.F, s.Q]];
      const Db: [YZ, YZ][] = [[s.N, s.J]], Ub: [YZ, YZ][] = [[s.V, s.W]], Rb: [YZ, YZ][] = [[G2, s.F]], Kb: [YZ, YZ][] = [[O, s.N]];
      const cross: [YZ, [YZ, YZ][]][] = [[G1, Rb], [G1, Kb], [s.N, Sb], [s.E1, Db], [s.V, Db], [s.V, Cb], [s.F, Sb], [s.F, Db], [s.Q, Ub]];
      for (const [pt, bs] of cross) for (const [a, b] of bs) { const dd = segPt(pt, a, b); if (dd < 22) Bk('stack', 50 * (22 - dd) ** 2); }
    }
    if (i === 0) {
      const yTop = Math.max(...poly.map((q) => q.y));
      if (yTop > 327) Bk('stowed', 50 * (yTop - 327) ** 2);
      const zMax = Math.max(...poly.map((q) => q.z), ...[s.E1, s.F, s.Q, s.W, s.V, s.J].map((q) => q.z + BAR_R));
      if (zMax > LEG_FACE - 3) Bk('stowed', 50 * (zMax - LEG_FACE + 3) ** 2);
      if (Math.abs(ang / DEG - 90) > 0.01) Bk('stowed', 1e4);
    }
    if (i === NS) {
      const padTop = s.boardOrigin.y + BOARD.thick + BOARD.pad, far = Math.max(...poly.map((q) => q.z));
      Bk('full', 1e3 * ((ang / DEG) ** 2 + ((padTop - CUSHION_TOP) / 2) ** 2 + ((far - 712) / 2) ** 2));
      if (report) console.log(`full: ang ${(ang / DEG).toFixed(3)} padTop ${padTop.toFixed(2)} reach ${(far - LEG_FACE).toFixed(1)}`);
    }
  }
  Bk('fails', fails * 1e5);
  pen += 0.001 * (p.sE + p.r + p.d + p.u + p.rc);
  if (report) console.log('pen', pen.toFixed(3), JSON.stringify(Object.fromEntries(Object.entries(BUCKETS).filter(([, v]) => v > 0).map(([k, v]) => [k, Math.round(v * 10) / 10]))));
  return pen;
}

export function nelderMead(f: (x: number[]) => number, x0: number[], sc: number[], iters: number) {
  const n = x0.length;
  let pts = [x0.slice()];
  for (let i = 0; i < n; i++) { const q = x0.slice(); q[i] += sc[i]; pts.push(q); }
  let vals = pts.map((q) => f(q));
  for (let it = 0; it < iters; it++) {
    const idx = vals.map((_, i) => i).sort((a, b) => vals[a] - vals[b]);
    pts = idx.map((i) => pts[i]); vals = idx.map((i) => vals[i]);
    const c = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += pts[i][j] / n;
    const w = pts[n];
    const xr = c.map((cj, j) => cj + (cj - w[j])), fr = f(xr);
    if (fr < vals[0]) { const xe = c.map((cj, j) => cj + 2 * (cj - w[j])), fe = f(xe); if (fe < fr) { pts[n] = xe; vals[n] = fe; } else { pts[n] = xr; vals[n] = fr; } }
    else if (fr < vals[n - 1]) { pts[n] = xr; vals[n] = fr; }
    else { const xc = c.map((cj, j) => cj + 0.5 * (w[j] - cj)), fc = f(xc); if (fc < vals[n]) { pts[n] = xc; vals[n] = fc; } else for (let i = 1; i <= n; i++) { pts[i] = pts[i].map((v, j) => pts[0][j] + 0.5 * (v - pts[0][j])); vals[i] = f(pts[i]); } }
  }
  const bi = vals.indexOf(Math.min(...vals));
  return { x: pts[bi], v: vals[bi] };
}

if (process.argv[1]?.endsWith('synth4.mts')) {
  const seed = Number(process.argv[2] ?? 1), restarts = Number(process.argv[3] ?? 6), IT = Number(process.env.IT ?? 1500);
  const TRIES = Number(process.env.TRIES ?? 6000);
  let st = seed >>> 0;
  const rnd = () => ((st = (st * 1664525 + 1013904223) >>> 0) / 4294967296);
  let best: { x: number[]; v: number } | null = null;
  const start = process.env.X0 ? JSON.parse(process.env.X0) : null;
  for (let kk = 0; kk < restarts; kk++) {
    let x0: number[] = start ? start.map((v: number, i: number) => (i === GSEL || seed === 1 ? v : v + (rnd() - 0.5) * (HI[i] - LO[i]) * 0.06)) : [], v0 = start ? score4(x0) : Infinity;
    if (!start) for (let t = 0; t < TRIES; t++) {
      const x = LO.map((lo, i) => lo + rnd() * (HI[i] - lo));
      x[GSEL] = rnd() < 0.5 ? 0 : 1;
      const v = score4(x);
      if (v < v0) { v0 = v; x0 = x; }
    }
    const sc = LO.map((lo, i) => (HI[i] - lo) * (start ? 0.02 : 0.08)); sc[GSEL] = 0;
    let res = nelderMead(score4, x0, sc, IT);
    for (let rep = 0; rep < 4; rep++) res = nelderMead(score4, res.x, sc.map((v) => (v * 0.5) / (rep + 1)), IT);
    if (!best || res.v < best.v) best = res;
    console.log(`restart ${kk}: rand ${v0.toFixed(1)} → ${res.v.toFixed(3)} (best ${best.v.toFixed(3)})`);
  }
  console.log('BESTX', JSON.stringify(best!.x.map((v) => Number(v.toFixed(4)))));
  console.log('PARAMS', JSON.stringify(build(best!.x)));
  score4(best!.x, true);
}
