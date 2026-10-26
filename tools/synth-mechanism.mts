/**
 * Kinematic synthesis for the one-lever mechanism (design record — rerun to explore):
 *   npx tsx tools/synth-mechanism.mts [seed] [restarts]
 * Scores a parameter vector against the rev 5 targets with 2D (YZ) clearance to the frame, then Nelder–Mead.
 */
import { solveMech, type MechParams } from '../src/mechanism.ts';
import type { YZ } from '../src/geom3.ts';

type Rect = { z0: number; z1: number; y0: number; y1: number };
const APRON: Rect = { z0: 246, z1: 294, y0: 330, y1: 380 };
const FSTR: Rect = { z0: 256, z1: 284, y0: 24, y1: 60 };
const SEAT: Rect = { z0: -245, z1: 322, y0: 359, y1: 520 };
const OBST = [APRON, FSTR, SEAT];
const LEG_FACE = 294;
const CUSHION_TOP = 438;
export const BOARD = { depth: 240, thick: 18, pad: 30, padDepth: 210 };

function segPt(p: YZ, a: YZ, b: YZ) {
  const dy = b.y - a.y, dz = b.z - a.z;
  const L = dy * dy + dz * dz;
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
const rectCorners = (r: Rect): YZ[] => [{ y: r.y0, z: r.z0 }, { y: r.y0, z: r.z1 }, { y: r.y1, z: r.z1 }, { y: r.y1, z: r.z0 }];
/** Distance between a convex polygon and a rect (0 when overlapping). */
function polyRect(poly: YZ[], r: Rect): number {
  const rc = rectCorners(r);
  if (poly.some((p) => inRect(p, r))) return 0;
  const inPoly = (p: YZ) => {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const c = Math.sign((b.z - a.z) * (p.y - a.y) - (b.y - a.y) * (p.z - a.z));
      if (s === 0) s = c;
      else if (c !== 0 && c !== s) return false;
    }
    return true;
  };
  if (rc.some(inPoly)) return 0;
  let m = Infinity;
  for (let i = 0; i < poly.length; i++) for (let j = 0; j < 4; j++) m = Math.min(m, segSeg(poly[i], poly[(i + 1) % poly.length], rc[j], rc[(j + 1) % 4]));
  return m;
}
function segRect(a: YZ, b: YZ, r: Rect) {
  return polyRect([a, b], r);
}
export function boardPoly(o: YZ, ang: number): YZ[] {
  const c = Math.cos(ang), s = Math.sin(ang);
  const W = (ly: number, lz: number): YZ => ({ y: o.y + ly * c - lz * s, z: o.z + ly * s + lz * c });
  const h = BOARD.depth / 2, t = BOARD.thick + BOARD.pad;
  return [W(0, -h), W(0, h), W(t, h), W(t, -h)];
}

const NAMES = ['Oy', 'Oz', 'rc', 'gN', 'G1y', 'G1z', 'sM', 'sE', 'tM', 'tE', 'k', 'bl', 'b1y', 'b1z', 'thb', 'phiMax'] as const;
const LO = [170, -120, 40, -180, 110, -60, 60, 150, 60, 150, 60, 40, -130, -110, -180, 45];
const HI = [330, 160, 120, 180, 345, 228, 380, 560, 420, 620, 360, 260, -15, 110, 180, 58];
const BACK_DUMMY = { r2: 60, g2: 180, H: { y: 430, z: -270 }, rb: 90, alpha: 180, db: 300, branch: 1 as const };

export function toParams(x: number[], mB: 1 | -1, fB: 1 | -1): MechParams {
  return {
    O: { y: x[0], z: x[1] }, rc: x[2], gN: x[3], G1: { y: x[4], z: x[5] }, sM: x[6], sE: x[7], tM: x[8], tE: x[9],
    k: x[10], bl: x[11], b1: { y: x[12], z: x[13] }, thb: x[14], phiMax: x[15], mBranch: mB, fBranch: fB, back: BACK_DUMMY,
  };
}

const NS = Number(process.env.NS ?? 24);
export const BUCKETS: Record<string, number> = {};
export function score(x: number[], mB: 1 | -1, fB: 1 | -1, report = false, bounds = true): number {
  let pen = 0;
  const B = (k: string, v: number) => { pen += v; if (report) BUCKETS[k] = (BUCKETS[k] ?? 0) + v; };
  if (report) for (const k of Object.keys(BUCKETS)) delete BUCKETS[k];
  if (bounds) for (let i = 0; i < x.length; i++) {
    if (x[i] < LO[i]) pen += 100 * (LO[i] - x[i]) ** 2;
    if (x[i] > HI[i]) pen += 100 * (x[i] - HI[i]) ** 2;
  }
  const p = toParams(x, mB, fB);
  if (p.sE < p.sM + 40) pen += 50 * (p.sM + 40 - p.sE) ** 2;
  if (p.tE < p.tM + 40) pen += 50 * (p.tM + 40 - p.tE) ** 2;
  let prevAng = Infinity, fails = 0;
  const out: string[] = [];
  for (let i = 0; i <= NS; i++) {
    const phi = (p.phiMax * i) / NS;
    const s = solveMech(p, phi);
    if (!s) { fails++; continue; }
    const ang = s.boardAngle;
    // keep angle continuous near ±π
    if (ang > prevAng + 1e-4) B('mono', 4e5 * (ang - prevAng) ** 2 + 50);
    prevAng = ang;
    for (const sn of [s.sinTx.M, s.sinTx.F]) if (sn < 0.4) B('tx', 400 * (0.4 - sn) ** 2 * 100);
    const poly = boardPoly(s.boardOrigin, ang);
    const minY = Math.min(...poly.map((q) => q.y));
    if (minY < 40) B('floor', (40 - minY) ** 2);
    OBST.forEach((r, ri) => { const d = polyRect(poly, r); if (d < 5) B('board-obst' + ri, 20 * (5 - d) ** 2); });
    const tube = (q: YZ[]) => { for (let j = 0; j < q.length; j++) { const d = segPt(p.O, q[j], q[(j + 1) % q.length]); if (d < 40) B('board-tube', 5 * (40 - d) ** 2); } };
    tube(poly);
    const bars: [YZ, YZ][] = [[p.G1, s.E1], [s.N, s.E2], [s.E2, s.F], [s.E1, s.F]];
    for (const [a, b] of bars) {
      OBST.forEach((r, ri) => { const d = segRect(a, b, r); if (d < 20) B('bar-obst' + ri, 20 * (20 - d) ** 2); });
      for (const q of [a, b]) if (q.y < 20) B('bar-floor', (20 - q.y) ** 2);
    }
    for (const [a, b] of [[p.G1, s.E1], [s.E2, s.F], [s.E1, s.F]] as [YZ, YZ][]) { const d = segPt(p.O, a, b); if (d < 38) B('bar-tube', 5 * (38 - d) ** 2); }
    if (i === 0) {
      const zMax = Math.max(...poly.map((q) => q.z), s.E1.z + 15, s.E2.z + 15, s.F.z + 15, s.M.z + 15);
      if (zMax > LEG_FACE - 3) pen += 30 * (zMax - LEG_FACE + 3) ** 2;
      const yMax = Math.max(...poly.map((q) => q.y));
      if (yMax > 326) pen += 30 * (yMax - 326) ** 2;
      pen += 2000 * (ang - Math.PI / 2) ** 2 * 100;
      if (report) out.push(`stowed: ang ${(ang * 180 / Math.PI).toFixed(1)}° zMax ${zMax.toFixed(1)} yMax ${yMax.toFixed(1)} minY ${minY.toFixed(1)}`);
    }
    if (i === NS) {
      const padTop = s.boardOrigin.y + BOARD.thick + BOARD.pad;
      const far = Math.max(...poly.map((q) => q.z));
      pen += 3000 * ang ** 2 * 100;
      pen += 2 * (padTop - CUSHION_TOP) ** 2;
      if (far < LEG_FACE + 415) pen += 10 * (LEG_FACE + 415 - far) ** 2;
      if (report) out.push(`full: ang ${(ang * 180 / Math.PI).toFixed(2)}° padTop ${padTop.toFixed(1)} far ${far.toFixed(1)} (reach ${(far - LEG_FACE).toFixed(1)})`);
    }
  }
  pen += fails * 2e4;
  // prefer compact links
  pen += 0.002 * (p.sE + p.tE + p.k + p.bl);
  if (report) console.log(out.join('\n'), `\nfails ${fails} pen ${pen.toFixed(2)}`, JSON.stringify(Object.fromEntries(Object.entries(BUCKETS).map(([k, v]) => [k, Math.round(v)]))));
  return pen;
}

function nelderMead(f: (x: number[]) => number, x0: number[], scale: number[], iters: number): { x: number[]; v: number } {
  const n = x0.length;
  let pts = [x0.slice()];
  for (let i = 0; i < n; i++) { const p = x0.slice(); p[i] += scale[i]; pts.push(p); }
  let vals = pts.map(f);
  for (let it = 0; it < iters; it++) {
    const idx = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b]);
    pts = idx.map((i) => pts[i]); vals = idx.map((i) => vals[i]);
    const c = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += pts[i][j] / n;
    const w = pts[n];
    const xr = c.map((cj, j) => cj + (cj - w[j]));
    const fr = f(xr);
    if (fr < vals[0]) {
      const xe = c.map((cj, j) => cj + 2 * (cj - w[j]));
      const fe = f(xe);
      if (fe < fr) { pts[n] = xe; vals[n] = fe; } else { pts[n] = xr; vals[n] = fr; }
    } else if (fr < vals[n - 1]) { pts[n] = xr; vals[n] = fr; }
    else {
      const xc = c.map((cj, j) => cj + 0.5 * (w[j] - cj));
      const fc = f(xc);
      if (fc < vals[n]) { pts[n] = xc; vals[n] = fc; }
      else {
        for (let i = 1; i <= n; i++) { pts[i] = pts[i].map((v, j) => pts[0][j] + 0.5 * (v - pts[0][j])); vals[i] = f(pts[i]); }
      }
    }
  }
  const b = vals.indexOf(Math.min(...vals));
  return { x: pts[b], v: vals[b] };
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

if (process.argv[1]?.endsWith('synth-mechanism.mts')) {
  const seed = Number(process.argv[2] ?? 1), restarts = Number(process.argv[3] ?? 40);
  const r = rng(seed);
  let best: { x: number[]; v: number; mB: 1 | -1; fB: 1 | -1 } | null = null;
  for (let k = 0; k < restarts; k++) {
    const mB = (r() < 0.5 ? 1 : -1) as 1 | -1, fB = (r() < 0.5 ? 1 : -1) as 1 | -1;
    // sample until kinematically feasible-ish
    let x0: number[] = [], v0 = Infinity;
    for (let t = 0; t < 400; t++) {
      const x = LO.map((lo, i) => lo + r() * (HI[i] - lo));
      const v = score(x, mB, fB);
      if (v < v0) { v0 = v; x0 = x; }
    }
    const sc = LO.map((lo, i) => (HI[i] - lo) * 0.15);
    let res = nelderMead((x) => score(x, mB, fB), x0, sc, 3000);
    for (let rep = 0; rep < 4; rep++) res = nelderMead((x) => score(x, mB, fB), res.x, sc.map((s) => s * 0.3 / (rep + 1)), 3000);
    if (!best || res.v < best.v) best = { ...res, mB, fB };
    console.log(`restart ${k}: ${res.v.toFixed(2)} (best ${best.v.toFixed(2)})`);
  }
  console.log('BEST', best!.v, 'mB', best!.mB, 'fB', best!.fB);
  console.log(JSON.stringify(Object.fromEntries(NAMES.map((n, i) => [n, Number(best!.x[i].toFixed(2))]))));
  score(best!.x, best!.mB, best!.fB, true);
}
