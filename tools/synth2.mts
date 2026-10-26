/**
 * Precision-position synthesis (design record):  npx tsx tools/synth2.mts [seed] [restarts]
 * The board's stowed and full poses are fixed; G1 sits on the perpendicular bisector of the bracket pin E1's two
 * positions, the crank phase solves |M−N| equal at both ends, and tE solves |F−E2| equal at both ends, so the
 * end poses are exact and the search only shapes the motion in between (monotonic, clear, well-conditioned).
 */
import { solveMech, type MechParams } from '../src/mechanism.ts';
import { assemblySign, type YZ } from '../src/geom3.ts';
import { score, BOARD } from './synth-mechanism.mts';

const DEG = Math.PI / 180;
const rot = (v: YZ, a: number): YZ => ({ y: v.y * Math.cos(a) - v.z * Math.sin(a), z: v.y * Math.sin(a) + v.z * Math.cos(a) });
const add = (a: YZ, b: YZ): YZ => ({ y: a.y + b.y, z: a.z + b.z });
const sub = (a: YZ, b: YZ): YZ => ({ y: a.y - b.y, z: a.z - b.z });
const dot = (a: YZ, b: YZ) => a.y * b.y + a.z * b.z;
const nrm = (a: YZ) => Math.hypot(a.y, a.z);
const dir = (t: number): YZ => ({ y: Math.cos(t), z: Math.sin(t) });

export const POSE0 = { o: { y: 195, z: 243 }, a: 90 * DEG };
export const POSE1 = { o: { y: 438 - BOARD.thick - BOARD.pad, z: 712 - BOARD.depth / 2 }, a: 0 };

/** x = [b1y, b1z, b2y, b2z, u, mfrac, Oy, Oz, rc, phiMax, gSel, sEextra] */
export function build(x: number[]): { p: MechParams; ok: boolean } | null {
  const [b1y, b1z, b2y, b2z, u, mfrac, Oy, Oz, rc, phiMax, gSel] = x;
  const b1 = { y: b1y, z: b1z }, b2 = { y: b2y, z: b2z };
  const E10 = add(POSE0.o, rot(b1, POSE0.a)), E11 = add(POSE1.o, rot(b1, POSE1.a));
  const F0 = add(POSE0.o, rot(b2, POSE0.a)), F1 = add(POSE1.o, rot(b2, POSE1.a));
  const mid = { y: (E10.y + E11.y) / 2, z: (E10.z + E11.z) / 2 };
  const d = sub(E11, E10), dl = nrm(d);
  const perp = { y: -d.z / dl, z: d.y / dl };
  const G1 = add(mid, { y: perp.y * u, z: perp.z * u });
  const sE = nrm(sub(E10, G1));
  const sM = sE * mfrac;
  const M0 = add(G1, { y: (E10.y - G1.y) * mfrac, z: (E10.z - G1.z) * mfrac });
  const M1 = add(G1, { y: (E11.y - G1.y) * mfrac, z: (E11.z - G1.z) * mfrac });
  const O = { y: Oy, z: Oz };
  const phi = phiMax * DEG;
  // |M0 − O − rc d(g)|² = |M1 − O − rc d(g − φ)|²  →  A cos g + B sin g = C
  const a0 = sub(M0, O), a1 = sub(M1, O);
  // d(g)·a0 = a0.y cos g + a0.z sin g ; d(g−φ)·a1 = a1.y cos(g−φ) + a1.z sin(g−φ)
  //   = cos g (a1.y cosφ − a1.z sinφ) + sin g (a1.y sinφ + a1.z cosφ)
  const A = -2 * rc * a0.y + 2 * rc * (a1.y * Math.cos(phi) - a1.z * Math.sin(phi));
  const B = -2 * rc * a0.z + 2 * rc * (a1.y * Math.sin(phi) + a1.z * Math.cos(phi));
  const C = dot(a1, a1) - dot(a0, a0);
  const R = Math.hypot(A, B);
  if (R < 1e-9 || Math.abs(C) > R) return null;
  const base = Math.atan2(B, A), off = Math.acos(C / R);
  const g = gSel < 0.5 ? base + off : base - off;
  const N0 = add(O, { y: rc * Math.cos(g), z: rc * Math.sin(g) });
  const N1 = add(O, { y: rc * Math.cos(g - phi), z: rc * Math.sin(g - phi) });
  const tM = nrm(sub(M0, N0));
  const uT0 = { y: (M0.y - N0.y) / tM, z: (M0.z - N0.z) / tM }, uT1 = { y: (M1.y - N1.y) / tM, z: (M1.z - N1.z) / tM };
  const f0 = sub(F0, N0), f1 = sub(F1, N1);
  const den = 2 * (dot(uT0, f0) - dot(uT1, f1));
  if (Math.abs(den) < 1e-9) return null;
  const tE = (dot(f0, f0) - dot(f1, f1)) / den;
  const E20 = add(N0, { y: uT0.y * tE, z: uT0.z * tE });
  const k = nrm(sub(F0, E20));
  const bl = nrm(sub(b2, b1));
  const thb = Math.atan2(b2.z - b1.z, b2.y - b1.y) / DEG;
  const mB = assemblySign(G1, N0, M0) as 1 | -1;
  const fB = assemblySign(E20, E10, F0) as 1 | -1;
  if (!mB || !fB) return null;
  const p: MechParams = {
    O, rc, gN: g / DEG, G1, sM, sE, tM, tE, k, bl, b1, thb, phiMax, mBranch: mB, fBranch: fB,
    back: { r2: 60, g2: 180, H: { y: 430, z: -270 }, rb: 90, alpha: 180, db: 300, branch: 1 },
  };
  return { p, ok: true };
}

export function toX(p: MechParams): number[] {
  return [p.O.y, p.O.z, p.rc, p.gN, p.G1.y, p.G1.z, p.sM, p.sE, p.tM, p.tE, p.k, p.bl, p.b1.y, p.b1.z, p.thb, p.phiMax];
}

const LO = [-140, -110, -140, -110, -500, 0.2, 170, -150, 40, 45, 0];
const HI = [-15, 110, -15, 110, 500, 0.8, 330, 180, 120, 58, 1];
export function score2(x: number[], report = false): number {
  let pen = 0;
  for (let i = 0; i < x.length; i++) {
    if (x[i] < LO[i]) pen += 1e3 * (LO[i] - x[i]) ** 2;
    if (x[i] > HI[i]) pen += 1e3 * (x[i] - HI[i]) ** 2;
  }
  const b = build(x);
  if (!b) return 1e10 + pen;
  const p = b.p;
  // end pose must reproduce (branch held all the way)
  const s1 = solveMech(p, p.phiMax);
  if (!s1) return 1e9 + pen;
  pen += 100 * ((s1.boardOrigin.y - POSE1.o.y) ** 2 + (s1.boardOrigin.z - POSE1.o.z) ** 2);
  if (p.tE < p.tM + 30) pen += 20 * (p.tM + 30 - p.tE) ** 2;
  if (p.k < 50) pen += 20 * (50 - p.k) ** 2;
  if (p.bl < 50) pen += 20 * (50 - p.bl) ** 2;
  // G1 on the plate (below the seat cleat, behind the front post)
  if (p.G1.z > 268) pen += 200 * (p.G1.z - 268) ** 2;
  if (p.G1.z < -220) pen += 20 * (-220 - p.G1.z) ** 2;
  if (p.G1.y > (p.G1.z > 240 ? 312 : 340)) pen += 200 * (p.G1.y - (p.G1.z > 240 ? 312 : 340)) ** 2;
  if (p.G1.y < 110) pen += 20 * (110 - p.G1.y) ** 2;
  if (Math.hypot(p.G1.y - p.O.y, p.G1.z - p.O.z) < 60) pen += 20 * (60 - Math.hypot(p.G1.y - p.O.y, p.G1.z - p.O.z)) ** 2;
  if (report) console.log('score2 own pen', pen.toFixed(1));
  return pen + score(toX(p), p.mBranch, p.fBranch, report, false);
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

if (process.argv[1]?.endsWith('synth2.mts')) {
  const seed = Number(process.argv[2] ?? 1), restarts = Number(process.argv[3] ?? 10);
  let s = seed >>> 0;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  let best: { x: number[]; v: number } | null = null;
  for (let kk = 0; kk < restarts; kk++) {
    let x0: number[] = [], v0 = Infinity;
    for (let t = 0; t < 3000; t++) {
      const x = LO.map((lo, i) => lo + r() * (HI[i] - lo));
      x[10] = r() < 0.5 ? 0 : 1;
      const v = score2(x);
      if (v < v0) { v0 = v; x0 = x; }
    }
    const sc = LO.map((lo, i) => (HI[i] - lo) * 0.1); sc[10] = 0;
    const IT = Number(process.env.IT ?? 2500);
    let res = nelderMead(score2, x0, sc, IT);
    for (let rep = 0; rep < 3; rep++) res = nelderMead(score2, res.x, sc.map((v) => (v * 0.4) / (rep + 1)), IT);
    if (!best || res.v < best.v) best = res;
    console.log(`restart ${kk}: rand ${v0.toFixed(1)} → ${res.v.toFixed(2)} (best ${best.v.toFixed(2)})`);
  }
  console.log('BESTX', JSON.stringify(best!.x.map((v) => Number(v.toFixed(3)))));
  const b = build(best!.x)!;
  console.log('PARAMS', JSON.stringify(b.p));
  score2(best!.x, true);
}
