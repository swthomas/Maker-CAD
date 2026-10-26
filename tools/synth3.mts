/**
 * Footrest synthesis for the crossed four-bar topology (design record):  npx tsx tools/synth3.mts [seed] [restarts]
 * Board stowed/full poses are fixed; ground pivots sit on the perpendicular bisectors of the bracket pins' two
 * positions (exact end poses); the crank phase solves equal drive-link length at both ends. The search shapes the
 * motion in between: monotonic, well-conditioned, clear of the frame in YZ.
 */
import { solveMech, dirAt, thetaOf, rotYZ, type MechParams } from '../src/mechanism.ts';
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
export const POSE0 = { o: { y: 195, z: 243 }, a: 90 * DEG };
export const POSE1 = { o: { y: CUSHION_TOP - BOARD.thick - BOARD.pad, z: 712 - BOARD.depth / 2 }, a: 0 };
const BAR_R = 15;

const add = (a: YZ, b: YZ): YZ => ({ y: a.y + b.y, z: a.z + b.z });
const sub = (a: YZ, b: YZ): YZ => ({ y: a.y - b.y, z: a.z - b.z });
const dot = (a: YZ, b: YZ) => a.y * b.y + a.z * b.z;
const nrm = (a: YZ) => Math.hypot(a.y, a.z);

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
function polyRect(poly: YZ[], r: Rect): number {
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

const BACK0 = { r2: 60, g2: 180, H: { y: 430, z: -270 }, rb: 90, alpha: 180, db: 300, branch: 1 as const };
/** Pole of the planar displacement taking (o0, a0) to (o1, a1). */
export function pole(o0: YZ, a0: number, o1: YZ, a1: number): YZ {
  const d = a1 - a0, c = Math.cos(d), sn = Math.sin(d);
  // P = (I − R)^{-1} (o1 − R o0)
  const Ro0 = rotYZ(o0, d), r = sub(o1, Ro0);
  const m00 = 1 - c, m01 = sn, m10 = -sn, m11 = 1 - c, det = m00 * m11 - m01 * m10;
  return { y: (m11 * r.y - m01 * r.z) / det, z: (-m10 * r.y + m00 * r.z) / det };
}
/** x = [θg1, g1, s1, θg2, g2, s2, jAlong, jPerp, Oy, Oz, rc, phiMax, gSel, o0y, o0z, a0deg] */
export function build(x: number[]): MechParams | null {
  const [tg1, g1, s1, tg2, g2, s2, jA, jP, Oy, Oz, rc, phiMax, gSel, o0y, o0z, a0d] = x;
  const P0 = { o: { y: o0y, z: o0z }, a: a0d * DEG };
  const Pc = pole(P0.o, P0.a, POSE1.o, POSE1.a), dl = (POSE1.a - P0.a) / DEG;
  const E10 = add(Pc, { y: s1 * Math.cos((tg1 - dl / 2) * DEG), z: s1 * Math.sin((tg1 - dl / 2) * DEG) });
  const F0 = add(Pc, { y: s2 * Math.cos((tg2 - dl / 2) * DEG), z: s2 * Math.sin((tg2 - dl / 2) * DEG) });
  const b1 = rotYZ(sub(E10, P0.o), -P0.a), b2 = rotYZ(sub(F0, P0.o), -P0.a);
  const E11 = add(POSE1.o, rotYZ(b1, POSE1.a)), F1 = add(POSE1.o, rotYZ(b2, POSE1.a));
  const G1 = add(Pc, { y: g1 * Math.cos(tg1 * DEG), z: g1 * Math.sin(tg1 * DEG) });
  const G2 = add(Pc, { y: g2 * Math.cos(tg2 * DEG), z: g2 * Math.sin(tg2 * DEG) });
  const sE = nrm(sub(E10, G1)), r = nrm(sub(F0, G2));
  if (Math.abs(nrm(sub(E11, G1)) - sE) > 1e-6 || Math.abs(nrm(sub(F1, G2)) - r) > 1e-6) throw new Error('bisector construction');
  const aS0 = thetaOf(sub(E10, G1)), aS1 = thetaOf(sub(E11, G1));
  const Jl = { y: jA, z: jP };
  const J0 = add(G1, rotYZ(Jl, aS0)), J1 = add(G1, rotYZ(Jl, aS1));
  const O = { y: Oy, z: Oz }, phi = phiMax * DEG;
  const a0 = sub(J0, O), a1 = sub(J1, O);
  const A = -2 * rc * a0.y + 2 * rc * (a1.y * Math.cos(phi) - a1.z * Math.sin(phi));
  const B = -2 * rc * a0.z + 2 * rc * (a1.y * Math.sin(phi) + a1.z * Math.cos(phi));
  const C = dot(a1, a1) - dot(a0, a0);
  const R = Math.hypot(A, B);
  if (R < 1e-9 || Math.abs(C) > R) return null;
  const base = Math.atan2(B, A), off = Math.acos(C / R);
  const g = gSel < 0.5 ? base + off : base - off;
  const N0 = add(O, { y: rc * Math.cos(g), z: rc * Math.sin(g) });
  const d = nrm(sub(J0, N0));
  const jB = assemblySign(G1, N0, J0) as 1 | -1, fB = assemblySign(G2, E10, F0) as 1 | -1;
  if (!jB || !fB) return null;
  const N1 = add(O, { y: rc * Math.cos(g - phi), z: rc * Math.sin(g - phi) });
  if (assemblySign(G1, N1, J1) !== jB || assemblySign(G2, E11, F1) !== fB) return null;
  return {
    O, rc, gN: g / DEG, d, G1, sE, J: Jl, G2, r, bl: nrm(sub(b2, b1)), b1, thb: thetaOf(sub(b2, b1)) / DEG,
    phiMax, jBranch: jB, fBranch: fB,
    back: { r2: 1, g2: 0, H: BACK0.H, rb: 50, alpha: 180, db: nrm(sub(O, BACK0.H)), branch: 1 },
    stow: P0,
  } as MechParams & { stow: typeof P0 };
}

export const BUCKETS: Record<string, number> = {};
const NS = Number(process.env.NS ?? 24);
function groundOK(G: YZ): number {
  // side plate: z ≤ 240, 110 ≤ y ≤ 345 ; front-post bracket: 240 < z ≤ 280, 110 ≤ y ≤ 310
  const yMax = G.z > 240 ? 310 : 345;
  let v = 0;
  if (G.z > 280) v += (G.z - 280) ** 2;
  if (G.z < -230) v += (-230 - G.z) ** 2;
  if (G.y > yMax) v += (G.y - yMax) ** 2;
  if (G.y < 110) v += (110 - G.y) ** 2;
  return v;
}
export function score3(x: number[], report = false): number {
  let pen = 0;
  const Bk = (k: string, v: number) => { pen += v; if (report) BUCKETS[k] = (BUCKETS[k] ?? 0) + v; };
  if (report) for (const k of Object.keys(BUCKETS)) delete BUCKETS[k];
  const p = build(x);
  if (!p) return 1e10;
  LO.forEach((lo, i) => { if (i !== GSEL && x[i] < lo) Bk('bounds', 1e3 * (lo - x[i]) ** 2); if (i !== GSEL && x[i] > HI[i]) Bk('bounds', 1e3 * (x[i] - HI[i]) ** 2); });
  Bk('ground', 200 * (groundOK(p.G1) + groundOK(p.G2)));
  const O = p.O;
  if (O.z > 200 || O.z < -200) Bk('O', 200 * (Math.abs(O.z) - 200) ** 2);
  if (O.y > 330) Bk('O', 200 * (O.y - 330) ** 2);
  if (O.y < 170) Bk('O', 200 * (170 - O.y) ** 2);
  if (p.rc < 35) Bk('O', 200 * (35 - p.rc) ** 2);
  if (p.phiMax < 42 || p.phiMax > 58) Bk('O', 1000 * (p.phiMax < 42 ? 42 - p.phiMax : p.phiMax - 58) ** 2);
  for (const [a, b] of [[p.G1, p.G2], [p.G1, O], [p.G2, O]] as [YZ, YZ][]) { const dd = nrm(sub(a, b)); if (dd < 55) Bk('spacing', 200 * (55 - dd) ** 2); }
  if (p.d < 60) Bk('len', 100 * (60 - p.d) ** 2);
  if (p.bl < 60) Bk('len', 100 * (60 - p.bl) ** 2);
  if (Math.hypot(p.J.y, p.J.z) < 45) Bk('len', 100 * (45 - Math.hypot(p.J.y, p.J.z)) ** 2);
  let prev = Infinity, fails = 0;
  for (let i = 0; i <= NS; i++) {
    const phi = (p.phiMax * i) / NS;
    const s = solveMech(p, phi);
    if (!s) { fails++; continue; }
    const ang = s.boardAngle;
    if (ang > prev - 1e-4) Bk('mono', 4e5 * (ang - prev + 1e-4) ** 2 + 20);
    prev = ang;
    for (const sn of [s.sinTx.J, s.sinTx.F]) if (sn < 0.45) Bk('tx', 4e4 * (0.45 - sn) ** 2);
    const poly = boardPoly(s.boardOrigin, ang);
    const minY = Math.min(...poly.map((q) => q.y));
    if (minY < 40) Bk('board-floor', 10 * (40 - minY) ** 2);
    OBST.forEach((rr, ri) => { const dd = polyRect(poly, rr); if (dd < 5) Bk('board-obst' + ri, 50 * (5 - dd) ** 2); });
    for (let j = 0; j < 4; j++) { const dd = segPt(O, poly[j], poly[(j + 1) % 4]); if (dd < 35) Bk('board-tube', 10 * (35 - dd) ** 2); }
    const bars: [YZ, YZ, boolean][] = [[p.G1, s.E1, true], [p.G1, s.J, true], [s.J, s.E1, true], [s.N, s.J, false], [p.G2, s.F, true], [s.E1, s.F, true], [O, s.N, false]];
    for (const [a, b, tube] of bars) {
      OBST.forEach((rr, ri) => { const dd = polyRect([a, b], rr); if (dd < BAR_R + 4) Bk('bar-obst' + ri, 50 * (BAR_R + 4 - dd) ** 2); });
      for (const q of [a, b]) if (q.y < 25) Bk('bar-floor', 10 * (25 - q.y) ** 2);
      if (tube) { const dd = segPt(O, a, b); if (dd < BAR_R + 21) Bk('bar-tube', 10 * (BAR_R + 21 - dd) ** 2); }
      else if (a !== O) { const dd = segPt(O, a, b); if (dd < 34) Bk('bar-tube', 10 * (34 - dd) ** 2); }
    }
    if (i === 0) {
      const yTop = Math.max(...poly.map((q) => q.y), s.E1.y + BAR_R, s.F.y + BAR_R);
      if (yTop > 327) Bk('stowed', 50 * (yTop - 327) ** 2);
      const zMax = Math.max(...poly.map((q) => q.z), s.E1.z + BAR_R, s.F.z + BAR_R, s.J.z + BAR_R);
      if (zMax > LEG_FACE - 3) Bk('stowed', 50 * (zMax - LEG_FACE + 3) ** 2);
    }
    if (i === NS) {
      const padTop = s.boardOrigin.y + BOARD.thick + BOARD.pad, far = Math.max(...poly.map((q) => q.z));
      Bk('full', 1e3 * ((ang / DEG) ** 2 + ((padTop - CUSHION_TOP) / 2) ** 2 + ((far - 712) / 2) ** 2));
    }
    if (i === NS && report) {
      const padTop = s.boardOrigin.y + BOARD.thick + BOARD.pad, far = Math.max(...poly.map((q) => q.z));
      console.log(`full: ang ${(ang / DEG).toFixed(2)} padTop ${padTop.toFixed(1)} reach ${(far - LEG_FACE).toFixed(1)}`);
    }
  }
  Bk('fails', fails * 1e5);
  pen += 0.002 * (p.sE + p.r + p.d + p.bl);
  if (report) console.log('pen', pen.toFixed(2), JSON.stringify(Object.fromEntries(Object.entries(BUCKETS).map(([k, v]) => [k, Math.round(v * 10) / 10]))));
  return pen;
}

function nelderMead(f: (x: number[]) => number, x0: number[], scale: number[], iters: number) {
  const n = x0.length;
  let pts = [x0.slice()];
  for (let i = 0; i < n; i++) { const q = x0.slice(); q[i] += scale[i]; pts.push(q); }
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

export const LO = [-230, -400, 60, -230, -400, 60, -150, -150, 170, -180, 35, 44, 0, 120, 150, 70];
export const HI = [-60, 700, 450, -60, 700, 450, 150, 150, 330, 180, 130, 58, 1, 207, 243, 110];
const GSEL = 12;
/** Cheap geometric pre-filter for random starts: ground pivots in their zones, stowed pins behind the leg face and under the rail. */
function plausible(x: number[]): boolean {
  const p = build(x) as (MechParams & { stow: { o: YZ; a: number } }) | null;
  if (!p) return false;
  if (groundOK(p.G1) > 0 || groundOK(p.G2) > 0) return false;
  const s0 = solveMech(p, 0);
  if (!s0) return false;
  return s0.E1.y < 320 && s0.F.y < 320 && s0.E1.z < 280 && s0.F.z < 280 && s0.E1.y > 30 && s0.F.y > 30;
}
if (process.argv[1]?.endsWith('synth3.mts')) {
  const seed = Number(process.argv[2] ?? 1), restarts = Number(process.argv[3] ?? 6), IT = Number(process.env.IT ?? 1500);
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  let best: { x: number[]; v: number } | null = null;
  for (let kk = 0; kk < restarts; kk++) {
    let x0: number[] = [], v0 = Infinity;
    for (let t = 0; t < 40000; t++) {
      const x = LO.map((lo, i) => lo + rnd() * (HI[i] - lo));
      x[GSEL] = rnd() < 0.5 ? 0 : 1;
      if (!plausible(x)) continue;
      const v = score3(x);
      if (v < v0) { v0 = v; x0 = x; }
    }
    const sc = LO.map((lo, i) => (HI[i] - lo) * 0.08); sc[GSEL] = 0;
    let res = nelderMead(score3, x0, sc, IT);
    for (let rep = 0; rep < 3; rep++) res = nelderMead(score3, res.x, sc.map((v) => (v * 0.4) / (rep + 1)), IT);
    if (!best || res.v < best.v) best = res;
    console.log(`restart ${kk}: rand ${v0.toFixed(1)} → ${res.v.toFixed(3)} (best ${best.v.toFixed(3)})`);
  }
  console.log('BESTX', JSON.stringify(best!.x.map((v) => Number(v.toFixed(4)))));
  console.log('PARAMS', JSON.stringify(build(best!.x)));
  score3(best!.x, true);
}
